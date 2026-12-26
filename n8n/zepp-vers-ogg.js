// Nœud Code n8n : remet l'Opus de la montre (paquets précédés de 8 octets) dans un fichier Ogg.
// Même conversion que hermes-plugin/bipwatch/zepp_opus.py.
const audio = $('Message de la montre').first().json.body.audio;
const data = Buffer.from(audio.data, 'base64');

function packetSamples(p) {
  const config = p[0] >> 3, code = p[0] & 3;
  const frame = config < 12 ? [480, 960, 1920, 2880][config & 3] : config < 16 ? [480, 960][config & 1] : [120, 240, 480, 960][config & 3];
  if (code === 3) return p.length > 1 ? frame * (p[1] & 63) : 0;
  return frame * (code === 0 ? 1 : 2);
}

function crc(buf) {
  let r = 0;
  for (const b of buf) {
    r = (r ^ (b << 24)) >>> 0;
    for (let i = 0; i < 8; i++) r = (r & 0x80000000 ? (r << 1) ^ 0x04c11db7 : r << 1) >>> 0;
  }
  return r;
}

function page(payload, laces, granule, sequence, flags) {
  const head = Buffer.alloc(27);
  head.write('OggS', 0, 'latin1');
  head[5] = flags;
  head.writeUInt32LE(granule, 6); // un message de 2 min tient largement sur 32 bits
  head.writeUInt32LE(0x42495057, 14);
  head.writeUInt32LE(sequence, 18);
  head[26] = laces.length;
  const out = Buffer.concat([head, Buffer.from(laces), payload]);
  out.writeUInt32LE(crc(out), 22);
  return out;
}

function lacing(size) {
  return [...Array(Math.floor(size / 255)).fill(255), size % 255];
}

function toOgg() {
  if (data.toString('latin1', 0, 4) === 'OggS') return data;
  const packets = [];
  const limit = (audio.duration_ms || 0) * 48;
  let pos = 0, total = 0;
  while (pos + 8 < data.length) {
    const size = data.readUInt32BE(pos);
    if (!size || size > 3832 || pos + 8 + size > data.length) break;
    const packet = data.subarray(pos + 8, pos + 8 + size);
    const samples = packetSamples(packet);
    if (!samples || (limit && total + samples > limit)) break;
    packets.push(packet);
    total += samples;
    pos += 8 + size;
  }
  if (!packets.length) throw new Error('Audio de la montre illisible');
  const head = Buffer.from([...Buffer.from('OpusHead'), 1, 1, 0x38, 1, 0x80, 0x3e, 0, 0, 0, 0, 0]);
  const tags = Buffer.from([...Buffer.from('OpusTags'), 8, 0, 0, 0, ...Buffer.from('bipwatch'), 0, 0, 0, 0]);
  const out = [page(head, lacing(head.length), 0, 0, 2), page(tags, lacing(tags.length), 0, 1, 0)];
  let granule = 0, sequence = 2, body = [], laces = [];
  packets.forEach((packet, i) => {
    body.push(packet);
    laces.push(...lacing(packet.length));
    granule += packetSamples(packet);
    const last = i === packets.length - 1;
    if (last || laces.length > 230) {
      out.push(page(Buffer.concat(body), laces, granule, sequence++, last ? 4 : 0));
      body = [];
      laces = [];
    }
  });
  return Buffer.concat(out);
}

const ogg = toOgg();
return [{ json: { octets: ogg.length }, binary: { audio: await this.helpers.prepareBinaryData(ogg, 'message.ogg', 'audio/ogg') } }];
