import { deflateRawSync, crc32 } from 'node:zlib';

export function archive(entries: [string, Buffer, number][]) {
  const contents: Buffer[] = [], dir: Buffer[] = [];
  let local = 0;
  for (const [name, data, method] of entries) {
    const encoded = Buffer.from(name), bytes = method === 8 ? deflateRawSync(data) : data;
    const header = Buffer.alloc(30), central = Buffer.alloc(46);
    header.writeUInt32LE(0x04034b50); header.writeUInt16LE(20, 4); header.writeUInt16LE(method, 8);
    header.writeUInt32LE(crc32(data), 14); header.writeUInt32LE(bytes.length, 18); header.writeUInt32LE(data.length, 22);
    header.writeUInt16LE(encoded.length, 26);
    central.writeUInt32LE(0x02014b50); central.writeUInt16LE(20, 6); central.writeUInt16LE(method, 10);
    central.writeUInt32LE(crc32(data), 16); central.writeUInt32LE(bytes.length, 20); central.writeUInt32LE(data.length, 24);
    central.writeUInt16LE(encoded.length, 28); central.writeUInt32LE(local, 42);
    contents.push(header, encoded, bytes); dir.push(central, encoded); local += header.length + encoded.length + bytes.length;
  }
  const table = Buffer.concat(dir), end = Buffer.alloc(22);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(entries.length, 8); end.writeUInt16LE(entries.length, 10);
  end.writeUInt32LE(table.length, 12); end.writeUInt32LE(local, 16);
  return new Uint8Array(Buffer.concat([...contents, table, end]));
}
