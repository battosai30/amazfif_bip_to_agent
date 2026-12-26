"""Canal Hermes pour l'app Voix Agent (Amazfit) : POST /v1/voice, puis GET /v1/voice/<id> si la réponse tarde.

Le format des échanges est le contrat HTTP v1 décrit dans docs/ARCHITECTURE.md.
"""

import asyncio
import base64
import binascii
import hmac
import logging
import re
import time
from dataclasses import dataclass, field
from pathlib import Path

from hermes_sdk import Plugin
from hermes_sdk.platform import (
    ApprovalCard,
    Attachment,
    ChatInfo,
    ClarifyCard,
    Inbound,
    Platform,
    PlatformTraits,
    Receipt,
)

from .zepp_opus import to_ogg

NAME = "bipwatch"
USER_ID = "montre"
CHAT_ID = "montre"
DEFAULT_HOST = "127.0.0.1"
DEFAULT_PORT = 8690
MAX_BODY = 2 * 1024 * 1024
MIN_TOKEN = 24
REPLY_WAIT = 2.0  # le téléphone abandonne une requête vers 10 s, envoi de l'audio compris
RETRY_MS = 1500
JOB_TTL = 3600.0
REPLY_MAX = 140  # au-delà, l'app coupe
_JOB_ID = re.compile(r"[A-Za-z0-9_-]{1,64}")

PROMPT = (
    "This message was spoken into a smartwatch and your answer is read on its tiny screen. "
    f"Your final answer must be one short plain-text sentence of at most {REPLY_MAX} characters: "
    "no Markdown, no lists, no links. Give the result itself, not how you got it."
)
_TEXTS = {
    "fr": {
        "audio": "Format audio non reconnu.",
        "failure": "Hermes n'a pas pu répondre.",
        "cancelled": "Demande interrompue.",
        "approval": "Hermes attend une validation : ouvre-le sur un autre appareil.",
    },
    "en": {
        "audio": "Unknown audio format.",
        "failure": "Hermes could not answer.",
        "cancelled": "Request interrupted.",
        "approval": "Hermes needs an approval: open it on another device.",
    },
}

logger = logging.getLogger(__name__)


def text_for(lang: str, key: str) -> str:
    return _TEXTS["fr" if lang.lower().startswith("fr") else "en"][key]


def plain(text: str) -> str:
    """Une seule ligne sans balises Markdown, coupée à la longueur affichée par la montre."""
    text = re.sub(r"\[([^\]]+)\]\([^)]*\)", r"\1", text)
    text = re.sub(r"[*`#]+|(?m:^\s*[->]\s+)", "", text)
    text = " ".join(text.split())
    return text if len(text) <= REPLY_MAX else text[: REPLY_MAX - 1].rstrip() + "…"


@dataclass
class Job:
    lang: str
    created: float = field(default_factory=time.monotonic)
    done: asyncio.Event = field(default_factory=asyncio.Event)
    status: str = "done"
    reply: str = ""
    other: str = ""
    audio: Path | None = None

    def finish(self, status: str, reply: str) -> None:
        if not self.done.is_set():
            self.status, self.reply = status, plain(reply)
            self.done.set()
            if self.audio is not None:
                self.audio.unlink(missing_ok=True)


class WatchTransport:
    def __init__(self, services) -> None:
        self.services = services
        self.jobs: dict[str, Job] = {}
        self.active: Job | None = None
        self.dispatch = None
        self.runner = None
        self.token = b""

    # ---- connexion : un petit serveur HTTP ----

    async def connect(self, dispatch, *, report_failure, is_reconnect) -> bool:
        from aiohttp import web

        token = self.services.secrets.get("BIPWATCH_TOKEN") or ""
        if len(token) < MIN_TOKEN:
            await report_failure(f"BIPWATCH_TOKEN doit faire au moins {MIN_TOKEN} caractères", retryable=False)
            return False
        self.token = f"Bearer {token}".encode()
        self.dispatch = dispatch
        extra = self.services.settings.platform(NAME).extra
        host, port = str(extra.get("host", DEFAULT_HOST)), int(extra.get("port", DEFAULT_PORT))
        # Hermes peut recharger ses plugins sans rouvrir cette connexion ; `services` cesse alors de répondre.
        # Rien ne doit donc le relire après connect().
        self.audio_dir = self.services.media_dir("audio")
        self.public_url = str(extra.get("public_url", "")).rstrip("/")

        app = web.Application(client_max_size=MAX_BODY)
        app.router.add_get("/health", self._health)
        app.router.add_post("/v1/voice", self._post_voice)
        app.router.add_get("/v1/voice/{id}", self._get_voice)
        self.runner = web.AppRunner(app, access_log=None)
        await self.runner.setup()
        try:
            await web.TCPSite(self.runner, host, port).start()
        except OSError as error:
            await self.disconnect()
            await report_failure(f"Port {port} indisponible : {error.strerror}", retryable=True)
            return False
        logger.info("Montre : écoute sur %s:%s", host, port)
        return True

    async def disconnect(self) -> None:
        self.dispatch = None
        for job in self.jobs.values():
            job.finish("error", text_for(job.lang, "cancelled"))
        runner, self.runner = self.runner, None
        if runner is not None:
            await runner.cleanup()

    # ---- HTTP ----

    def _allowed(self, request) -> bool:
        return hmac.compare_digest(request.headers.get("Authorization", "").encode(), self.token)

    async def _health(self, request):
        from aiohttp import web

        return web.json_response({"status": "ok"})

    async def _post_voice(self, request):
        from aiohttp import web

        if not self._allowed(request):
            return web.json_response({"status": "error"}, status=401)
        try:
            body = await request.json()
            audio = body["audio"]
            job_id = str(body["id"])
            data = base64.b64decode(audio["data"], validate=True)
            duration = int(audio.get("duration_ms") or 0)
            lang = str(body.get("lang") or "")
        except (ValueError, KeyError, TypeError, AttributeError, binascii.Error):
            return web.json_response({"status": "error"}, status=400)
        if body.get("v") != 1 or not _JOB_ID.fullmatch(job_id):
            return web.json_response({"status": "error"}, status=400)

        job = self.jobs.get(job_id)
        # Le même id renvoyé par le téléphone ne relance pas l'agent, sauf si la demande avait échoué.
        if job is None or (job.done.is_set() and job.status == "error"):
            logger.info("Montre : message %s reçu, envoyé par le téléphone à %s", job_id, str(body.get("ts"))[:30])
            self._forget_old_jobs()
            job = self.jobs[job_id] = Job(lang)
            try:
                await self._start(job_id, data, duration, lang)
            except ValueError as error:
                logger.warning("Montre : %s", error)
                job.finish("error", text_for(lang, "audio"))
            except Exception:
                logger.exception("Montre : message refusé")
                job.finish("error", text_for(lang, "failure"))
        try:
            await asyncio.wait_for(job.done.wait(), REPLY_WAIT)
        except TimeoutError:
            pass
        return web.json_response(self._state(request, job_id, job))

    async def _get_voice(self, request):
        from aiohttp import web

        if not self._allowed(request):
            return web.json_response({"status": "error"}, status=401)
        job_id = request.match_info["id"]
        job = self.jobs.get(job_id)
        if job is None:
            return web.json_response({"status": "error"}, status=404)
        return web.json_response(self._state(request, job_id, job))

    def _state(self, request, job_id: str, job: Job) -> dict:
        if job.done.is_set():
            return {"status": job.status, "reply": job.reply}
        scheme = "https" if request.headers.get("X-Forwarded-Proto") == "https" else request.scheme
        base = self.public_url or f"{scheme}://{request.host}"
        return {"status": "accepted", "poll_url": f"{base}/v1/voice/{job_id}", "retry_after_ms": RETRY_MS}

    def _forget_old_jobs(self) -> None:
        limit = time.monotonic() - JOB_TTL
        for job_id in [key for key, job in self.jobs.items() if job.created < limit]:
            del self.jobs[job_id]

    async def _start(self, job_id: str, data: bytes, duration: int, lang: str) -> None:
        # Un peu de marge : la durée est mesurée par l'app, pas par l'enregistreur.
        ogg = to_ogg(data, duration + 200 if duration else 0)
        path = self.audio_dir / f"montre-{job_id}.ogg"
        self.jobs[job_id].audio = path
        await asyncio.to_thread(path.write_bytes, ogg)
        prompt = f"{PROMPT} Answer in the language spoken" + (f" (watch language: {lang[:5]})." if lang else ".")
        await self.dispatch(
            Inbound(
                CHAT_ID, USER_ID, "", message_id=job_id, chat_name="Montre", user_name="Montre",
                kind="voice", media=(Attachment(str(path), "audio/ogg"),), channel_prompt=prompt,
            )
        )

    # ---- réponses de Hermes ----

    async def processing_started(self, chat_id: str, message_id: str | None) -> None:
        self.active = self.jobs.get(message_id or "")

    async def processing_finished(self, chat_id: str, message_id: str | None, outcome: str) -> None:
        job = self.jobs.get(message_id or "")
        if job is None:
            return
        if job.other:
            job.finish("done", job.other)
        elif outcome != "success":
            job.finish("error", text_for(job.lang, "cancelled" if outcome == "cancelled" else "failure"))
        # « success » sans texte : le message est en file (Hermes démarre ou est occupé), la réponse viendra.
        if self.active is job and job.done.is_set():
            self.active = None

    async def send(self, message) -> Receipt:
        job = self.jobs.get(message.reply_to or "") or self.active
        if job is None:
            return Receipt(False, error="Aucun message de la montre n'attend de réponse", permanent=True)
        if isinstance(message.payload, ApprovalCard):
            # Jamais de validation depuis la montre : on prévient, et la demande expire si personne n'y répond.
            job.finish("done", text_for(job.lang, "approval"))
        elif isinstance(message.payload, ClarifyCard):
            # La prochaine phrase dictée répondra à la question.
            job.finish("done", message.text)
        elif message.payload is not None:
            return Receipt(False, error="La montre n'affiche que du texte", permanent=True)
        elif (message.metadata or {}).get("notify"):
            job.finish("done", message.text)
        elif not message.interim and not message.text.startswith("🎙"):  # écho de la transcription
            job.other = message.text
        return Receipt(True, message_id=f"montre-{time.monotonic_ns()}")

    async def get_chat_info(self, chat_id: str) -> ChatInfo:
        return ChatInfo("Montre", "dm")


def available() -> bool:
    try:
        import aiohttp  # noqa: F401
    except ImportError:
        return False
    return True


plugin = Plugin()
plugin.platform(
    Platform(
        name=NAME,
        label="Montre Amazfit",
        available=available,
        create=WatchTransport,
        cards=True,
        configured=lambda services: bool(services.secrets.get("BIPWATCH_TOKEN")),
        allowed_users_env="BIPWATCH_ALLOWED_USERS",
        required_env=("BIPWATCH_TOKEN", "BIPWATCH_ALLOWED_USERS"),
        install_hint="pip install aiohttp",
        traits=PlatformTraits(
            supports_message_editing=False,
            display_tier="minimal",
            emoji="⌚",
            listen_port=("port", DEFAULT_PORT),
        ),
    )
)
