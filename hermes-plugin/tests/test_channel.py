"""Le canal face à une fausse passerelle. À lancer avec le Python de Hermes (voir README)."""

import asyncio
import base64
import importlib.util
import socket
import struct
import sys
from contextlib import asynccontextmanager
from pathlib import Path
from types import SimpleNamespace

import aiohttp
import pytest
from hermes_sdk.platform import ApprovalCard, ClarifyCard, Outbound

ROOT = Path(__file__).parents[1] / "bipwatch"
spec = importlib.util.spec_from_file_location("bipwatch", ROOT / "__init__.py", submodule_search_locations=[str(ROOT)])
bipwatch = sys.modules["bipwatch"] = importlib.util.module_from_spec(spec)
spec.loader.exec_module(bipwatch)

TOKEN = "t" * 32
PACKET = bytes([9 << 3]) + b"\x01" * 37
AUDIO = b"".join(struct.pack(">II", len(PACKET), 0) + PACKET for _ in range(50))


def body(job_id="m1", audio=AUDIO, **extra):
    data = base64.b64encode(audio).decode()
    return {"v": 1, "id": job_id, "lang": "fr-FR", "audio": {"data": data, "duration_ms": 1000}, **extra}


@asynccontextmanager
async def channel(tmp_path, answer, monkeypatch, wait=0.3, token=TOKEN):
    """`answer(transport, inbound)` joue le rôle de Hermes, en tâche de fond comme la vraie passerelle."""
    monkeypatch.setattr(bipwatch, "REPLY_WAIT", wait)
    with socket.socket() as probe:
        probe.bind(("127.0.0.1", 0))
        port = probe.getsockname()[1]
    services = SimpleNamespace(
        secrets=SimpleNamespace(get=lambda name: token),
        settings=SimpleNamespace(platform=lambda name: SimpleNamespace(extra={"port": port})),
        media_dir=lambda kind: tmp_path,
    )
    transport, tasks, failures = bipwatch.WatchTransport(services), [], []

    async def dispatch(inbound):
        async def turn():
            await transport.processing_started(inbound.chat_id, inbound.message_id)
            outcome = await answer(transport, inbound)
            await transport.processing_finished(inbound.chat_id, inbound.message_id, outcome or "success")

        tasks.append(asyncio.create_task(turn()))

    async def report_failure(reason, *, retryable):
        failures.append(reason)

    connected = await transport.connect(dispatch, report_failure=report_failure, is_reconnect=False)
    async with aiohttp.ClientSession(headers={"Authorization": f"Bearer {TOKEN}"}) as http:

        async def call(method, path, **kwargs):
            url = path if path.startswith("http") else f"http://127.0.0.1:{port}{path}"
            async with http.request(method, url, **kwargs) as response:
                return response.status, await response.json()

        yield SimpleNamespace(call=call, transport=transport, tasks=tasks, connected=connected, failures=failures)
    await asyncio.gather(*tasks)
    await transport.disconnect()


def say(text, **kwargs):
    return Outbound("montre", text, **kwargs)


FINAL = {"metadata": {"notify": True}}


def test_answers_with_the_final_text_only(tmp_path, monkeypatch):
    seen = []

    async def hermes(transport, inbound):
        seen.append((inbound, Path(inbound.media[0].path).read_bytes()[:4]))
        await transport.send(say('🎙️ "bonjour"'))
        await transport.send(say("je cherche…", interim=True))
        await transport.send(say("**Fait** : voir [le site](https://x.fr)", **FINAL))

    async def run():
        async with channel(tmp_path, hermes, monkeypatch) as c:
            assert await c.call("POST", "/v1/voice", json=body()) == (
                200, {"status": "done", "reply": "Fait : voir le site"})
            await c.call("POST", "/v1/voice", json=body())  # même id : pas de second tour
            assert len(c.tasks) == 1

    asyncio.run(run())
    inbound, magic = seen[0]
    assert (inbound.kind, inbound.user_id, magic) == ("voice", "montre", b"OggS")
    assert "140" in inbound.channel_prompt
    assert list(tmp_path.iterdir()) == []  # l'audio est effacé


def test_slow_answer_is_polled(tmp_path, monkeypatch):
    gate = asyncio.Event()

    async def hermes(transport, inbound):
        await gate.wait()
        await transport.send(say("Terminé", **FINAL))

    async def run():
        async with channel(tmp_path, hermes, monkeypatch) as c:
            _, state = await c.call("POST", "/v1/voice", json=body())
            assert state["status"] == "accepted" and state["poll_url"].endswith("/v1/voice/m1")
            gate.set()
            await asyncio.gather(*c.tasks)
            assert await c.call("GET", state["poll_url"]) == (200, {"status": "done", "reply": "Terminé"})
            _, behind_proxy = await c.call("GET", "/v1/voice/m1")
            assert behind_proxy["status"] == "done"

    asyncio.run(run())


def test_poll_url_is_https_behind_the_reverse_proxy(tmp_path, monkeypatch):
    async def hermes(transport, inbound):
        await asyncio.sleep(0.4)
        return "failure"

    async def run():
        async with channel(tmp_path, hermes, monkeypatch, wait=0.05) as c:
            headers = {"X-Forwarded-Proto": "https", "Host": "montre.example.fr"}
            _, state = await c.call("POST", "/v1/voice", json=body(), headers=headers)
            assert state["poll_url"] == "https://montre.example.fr/v1/voice/m1"
            await asyncio.gather(*c.tasks)
            _, state = await c.call("GET", "/v1/voice/m1")
            assert state == {"status": "error", "reply": "Hermes n'a pas pu répondre."}

    asyncio.run(run())


def test_a_failed_message_can_be_sent_again(tmp_path, monkeypatch):
    outcomes = ["failure", "success"]

    async def hermes(transport, inbound):
        outcome = outcomes.pop(0)
        if outcome == "success":
            await transport.send(say("Cette fois oui", **FINAL))
        return outcome

    async def run():
        async with channel(tmp_path, hermes, monkeypatch) as c:
            _, state = await c.call("POST", "/v1/voice", json=body())
            assert state["status"] == "error"
            _, state = await c.call("POST", "/v1/voice", json=body())
            assert state == {"status": "done", "reply": "Cette fois oui"}

    asyncio.run(run())


def test_a_queued_message_waits_for_its_answer(tmp_path, monkeypatch):
    async def hermes(transport, inbound):
        return "success"  # Hermes démarre : tour fini, rien d'envoyé

    async def run():
        async with channel(tmp_path, hermes, monkeypatch) as c:
            _, state = await c.call("POST", "/v1/voice", json=body())
            assert state["status"] == "accepted"
            assert (await c.transport.send(say("Voilà", **FINAL))).success
            _, state = await c.call("GET", "/v1/voice/m1")
            assert state == {"status": "done", "reply": "Voilà"}

    asyncio.run(run())


@pytest.mark.parametrize("payload, shown", [
    (ApprovalCard("s", "r", ()), "Hermes attend une validation : ouvre-le sur un autre appareil."),
    (ClarifyCard("s", "c", ("a", "b"), False), "Laquelle ?"),
])
def test_questions_reach_the_watch(tmp_path, monkeypatch, payload, shown):
    async def hermes(transport, inbound):
        await transport.send(say("Laquelle ?", payload=payload))

    async def run():
        async with channel(tmp_path, hermes, monkeypatch) as c:
            _, state = await c.call("POST", "/v1/voice", json=body())
            assert state == {"status": "done", "reply": shown}

    asyncio.run(run())


def test_refuses_bad_requests(tmp_path, monkeypatch):
    async def hermes(transport, inbound):
        raise AssertionError("aucun tour attendu")

    async def run():
        async with channel(tmp_path, hermes, monkeypatch) as c:
            wrong = {"Authorization": "Bearer wrong"}
            assert (await c.call("POST", "/v1/voice", json=body(), headers=wrong))[0] == 401
            assert (await c.call("GET", "/v1/voice/m1", headers=wrong))[0] == 401
            assert (await c.call("GET", "/v1/voice/m1"))[0] == 404
            for bad in ([], {}, body(job_id="../x"), body(v=2), body(audio=b"") | {"audio": {"data": "é"}}):
                assert (await c.call("POST", "/v1/voice", json=bad))[0] == 400
            _, state = await c.call("POST", "/v1/voice", json=body(audio=b"nothing like opus"))
            assert state == {"status": "error", "reply": "Format audio non reconnu."}
            assert not (await c.transport.send(say("message spontané", **FINAL))).success

    asyncio.run(run())


def test_needs_a_long_token(tmp_path, monkeypatch):
    async def run():
        async with channel(tmp_path, None, monkeypatch, token="court") as c:
            assert c.connected is False and "24" in c.failures[0]

    asyncio.run(run())
