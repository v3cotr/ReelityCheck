/**
 * ReelityCheck - Pure-JS ZIP Reader
 * Reads Instagram JSON export ZIP files directly in the browser with zero external libraries.
 * Supports STORE (0) and DEFLATE (8) via Web DecompressionStream, plus ZIP64 central directories.
 */
(function (root) {
  'use strict';

  const EOCD_SIG = 0x06054b50;
  const ZIP64_EOCD_LOCATOR_SIG = 0x07064b50;
  const ZIP64_EOCD_SIG = 0x06064b50;
  const CD_HEADER_SIG = 0x02014b50;
  const LOCAL_HEADER_SIG = 0x04034b50;

  const textDecoderUtf8 = new TextDecoder('utf-8', { fatal: false });

  function readUint64LE(view, offset) {
    const low = view.getUint32(offset, true);
    const high = view.getUint32(offset + 4, true);
    return high * 4294967296 + low;
  }

  function findEOCD(view, length) {
    // EOCD is at least 22 bytes, comment up to 65535 bytes
    const minOffset = Math.max(0, length - 65557);
    for (let i = length - 22; i >= minOffset; i--) {
      if (view.getUint32(i, true) === EOCD_SIG) {
        const commentLen = view.getUint16(i + 20, true);
        if (i + 22 + commentLen === length) {
          return i;
        }
      }
    }
    return -1;
  }

  async function inflateRaw(compressedBytes) {
    if (typeof DecompressionStream === 'undefined') {
      throw new Error(
        'Your browser does not support built-in ZIP decompression (DecompressionStream). Please update Chrome, Edge, Firefox, or Safari.'
      );
    }
    const ds = new DecompressionStream('deflate-raw');
    const writer = ds.writable.getWriter();
    // Write and close without awaiting write before reading to avoid backpressure deadlock
    const writePromise = writer.write(compressedBytes).then(() => writer.close());
    const response = new Response(ds.readable);
    const buffer = await response.arrayBuffer();
    await writePromise;
    return new Uint8Array(buffer);
  }

  function parseExtraZip64(view, extraOffset, extraLen, entry) {
    let pos = extraOffset;
    const end = extraOffset + extraLen;
    while (pos + 4 <= end) {
      const headerId = view.getUint16(pos, true);
      const dataSize = view.getUint16(pos + 2, true);
      pos += 4;
      if (headerId === 0x0001) {
        let p = pos;
        if (entry.uncompressedSize === 0xffffffff && p + 8 <= pos + dataSize) {
          entry.uncompressedSize = readUint64LE(view, p);
          p += 8;
        }
        if (entry.compressedSize === 0xffffffff && p + 8 <= pos + dataSize) {
          entry.compressedSize = readUint64LE(view, p);
          p += 8;
        }
        if (entry.localHeaderOffset === 0xffffffff && p + 8 <= pos + dataSize) {
          entry.localHeaderOffset = readUint64LE(view, p);
          p += 8;
        }
      }
      pos += dataSize;
    }
  }

  /**
   * Lists entries in a ZIP ArrayBuffer without decompressing them.
   * @param {ArrayBuffer} arrayBuffer
   * @returns {Array<{name: string, method: number, compressedSize: number, uncompressedSize: number, localHeaderOffset: number, isDirectory: boolean}>}
   */
  function listZipEntries(arrayBuffer) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const length = bytes.length;

    if (length < 22) {
      throw new Error('This file is too small to be a valid ZIP archive.');
    }

    const eocdOffset = findEOCD(view, length);
    if (eocdOffset === -1) {
      throw new Error('Could not find ZIP directory. Make sure you dropped a valid .zip file.');
    }

    let totalEntries = view.getUint16(eocdOffset + 10, true);
    let cdSize = view.getUint32(eocdOffset + 12, true);
    let cdOffset = view.getUint32(eocdOffset + 16, true);

    // Check for ZIP64 EOCD Locator right before EOCD
    if (
      (totalEntries === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) &&
      eocdOffset >= 20 &&
      view.getUint32(eocdOffset - 20, true) === ZIP64_EOCD_LOCATOR_SIG
    ) {
      const zip64EocdOffset = readUint64LE(view, eocdOffset - 12);
      if (zip64EocdOffset + 56 <= length && view.getUint32(zip64EocdOffset, true) === ZIP64_EOCD_SIG) {
        totalEntries = readUint64LE(view, zip64EocdOffset + 32);
        cdSize = readUint64LE(view, zip64EocdOffset + 40);
        cdOffset = readUint64LE(view, zip64EocdOffset + 48);
      }
    }

    const entries = [];
    let offset = cdOffset;
    const cdEnd = Math.min(length, cdOffset + cdSize);

    for (let i = 0; i < totalEntries && offset + 46 <= cdEnd; i++) {
      if (view.getUint32(offset, true) !== CD_HEADER_SIG) {
        break;
      }
      const method = view.getUint16(offset + 10, true);
      const compressedSize = view.getUint32(offset + 20, true);
      const uncompressedSize = view.getUint32(offset + 24, true);
      const nameLen = view.getUint16(offset + 28, true);
      const extraLen = view.getUint16(offset + 30, true);
      const commentLen = view.getUint16(offset + 32, true);
      const localHeaderOffset = view.getUint32(offset + 42, true);

      const nameBytes = bytes.subarray(offset + 46, offset + 46 + nameLen);
      const name = textDecoderUtf8.decode(nameBytes).replace(/\\/g, '/');

      const entry = {
        name,
        method,
        compressedSize,
        uncompressedSize,
        localHeaderOffset,
        isDirectory: name.endsWith('/'),
      };

      if (extraLen > 0) {
        parseExtraZip64(view, offset + 46 + nameLen, extraLen, entry);
      }

      entries.push(entry);
      offset += 46 + nameLen + extraLen + commentLen;
    }

    return entries;
  }

  /**
   * Extracts a single entry from the ZIP ArrayBuffer as a Uint8Array.
   */
  async function extractEntryBytes(arrayBuffer, entry) {
    const view = new DataView(arrayBuffer);
    const bytes = new Uint8Array(arrayBuffer);
    const lhOffset = entry.localHeaderOffset;

    if (lhOffset + 30 > bytes.length || view.getUint32(lhOffset, true) !== LOCAL_HEADER_SIG) {
      throw new Error(`Invalid local file header for ${entry.name}`);
    }

    const nameLen = view.getUint16(lhOffset + 26, true);
    const extraLen = view.getUint16(lhOffset + 28, true);
    const dataStart = lhOffset + 30 + nameLen + extraLen;
    const dataEnd = dataStart + entry.compressedSize;

    if (dataEnd > bytes.length) {
      throw new Error(`Unexpected end of ZIP file while reading ${entry.name}`);
    }

    const compressed = bytes.subarray(dataStart, dataEnd);
    if (entry.method === 0) {
      return compressed;
    }
    if (entry.method === 8) {
      return await inflateRaw(compressed);
    }
    throw new Error(`Unsupported ZIP compression method (${entry.method}) for ${entry.name}`);
  }

  /**
   * Reads only matching files (by default .json files) from a ZIP ArrayBuffer.
   * @param {ArrayBuffer} arrayBuffer
   * @param {{ filter?: (name: string) => boolean, onProgress?: (done: number, total: number) => void }} options
   * @returns {Promise<{ files: Array<{ name: string, text: string }>, totalEntries: number, skippedEntries: number, errors: string[] }>}
   */
  async function readZipTextFiles(arrayBuffer, options) {
    const opts = options || {};
    const filter = opts.filter || ((name) => name.toLowerCase().endsWith('.json'));
    const entries = listZipEntries(arrayBuffer);

    const matching = [];
    let skippedEntries = 0;
    let htmlFileCount = 0;
    const sampleFilePaths = [];

    for (const entry of entries) {
      if (entry.isDirectory) continue;
      const lower = entry.name.toLowerCase();
      if (lower.startsWith('__macosx/') || lower.includes('/._')) {
        skippedEntries++;
        continue;
      }
      if (lower.endsWith('.html') || lower.endsWith('.htm')) {
        htmlFileCount++;
      }
      if (sampleFilePaths.length < 15) {
        sampleFilePaths.push(entry.name);
      }
      if (filter(entry.name)) {
        matching.push(entry);
      } else {
        skippedEntries++;
      }
    }

    const files = [];
    const errors = [];

    for (let i = 0; i < matching.length; i++) {
      const entry = matching[i];
      try {
        const rawBytes = await extractEntryBytes(arrayBuffer, entry);
        const text = textDecoderUtf8.decode(rawBytes);
        files.push({ name: entry.name, text });
      } catch (err) {
        errors.push(`Could not extract ${entry.name}: ${err.message}`);
      }
      if (opts.onProgress) {
        opts.onProgress(i + 1, matching.length);
      }
    }

    return {
      files,
      totalEntries: entries.filter((e) => !e.isDirectory).length,
      skippedEntries,
      htmlFileCount,
      sampleFilePaths,
      errors,
    };
  }

  const api = {
    listZipEntries,
    extractEntryBytes,
    readZipTextFiles,
  };

  if (typeof module !== 'undefined' && module.exports) {
    module.exports = api;
  } else {
    root.ReelityCheck = root.ReelityCheck || {};
    root.ReelityCheck.ZipReader = api;
  }
})(typeof window !== 'undefined' ? window : globalThis);
