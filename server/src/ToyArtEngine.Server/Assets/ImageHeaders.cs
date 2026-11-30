using System.Buffers.Binary;

namespace ToyArtEngine.Server.Assets;

/// <summary>An image's size in pixels.</summary>
/// <param name="Width">Width.</param>
/// <param name="Height">Height.</param>
internal readonly record struct ImageSize(long Width, long Height);

/// <summary>
/// Step 3 of upload validation (§11.2): width and height from the image header alone, without
/// decoding pixels: PNG <c>IHDR</c>, the first JPEG <c>SOFn</c> marker, WebP <c>VP8 </c>/<c>VP8L</c>/<c>VP8X</c>
/// and the KTX2 header. Null when the header cannot be parsed.
/// </summary>
internal static class ImageHeaders
{
    /// <summary>Reads the size of an image of a sniffed format.</summary>
    /// <param name="format">The sniffed format (a texture format).</param>
    /// <param name="content">The seekable upload; it is rewound.</param>
    /// <returns>The size, or null when the header is unreadable.</returns>
    public static ImageSize? Read(UploadFormat format, Stream content)
    {
        ArgumentNullException.ThrowIfNull(content);
        content.Position = 0;
        return format switch
        {
            UploadFormat.Png => ReadPng(ReadHead(content, 24)),
            UploadFormat.WebP => ReadWebP(ReadHead(content, 30)),
            UploadFormat.Ktx2 => ReadKtx2(ReadHead(content, 28)),
            UploadFormat.Jpeg => ReadJpeg(content),
            _ => null,
        };
    }

    private static byte[] ReadHead(Stream content, int length)
    {
        var head = new byte[length];
        var read = content.ReadAtLeast(head, length, throwOnEndOfStream: false);
        return head[..read];
    }

    /// <summary>Signature (8), then the IHDR chunk: length (4), "IHDR", width and height (big-endian).</summary>
    private static ImageSize? ReadPng(ReadOnlySpan<byte> head)
    {
        if (head.Length < 24 || !head[12..16].SequenceEqual("IHDR"u8))
        {
            return null;
        }

        return new ImageSize(BinaryPrimitives.ReadUInt32BigEndian(head[16..20]), BinaryPrimitives.ReadUInt32BigEndian(head[20..24]));
    }

    /// <summary>"RIFF", size, "WEBP", then the first chunk's FourCC at 12 and its data at 20.</summary>
    private static ImageSize? ReadWebP(ReadOnlySpan<byte> head)
    {
        if (head.Length < 25)
        {
            return null;
        }

        var chunk = head[12..16];
        var data = head[20..];
        if (chunk.SequenceEqual("VP8 "u8))
        {
            // Lossy: a 3-byte frame tag, the start code 9D 01 2A, then 14-bit width and height.
            if (data.Length < 10 || data[3] != 0x9D || data[4] != 0x01 || data[5] != 0x2A)
            {
                return null;
            }

            return new ImageSize(BinaryPrimitives.ReadUInt16LittleEndian(data[6..8]) & 0x3FFF, BinaryPrimitives.ReadUInt16LittleEndian(data[8..10]) & 0x3FFF);
        }

        if (chunk.SequenceEqual("VP8L"u8))
        {
            // Lossless: the signature 0x2F, then 14 bits width − 1 and 14 bits height − 1.
            if (data[0] != 0x2F)
            {
                return null;
            }

            var bits = BinaryPrimitives.ReadUInt32LittleEndian(data[1..5]);
            return new ImageSize((bits & 0x3FFF) + 1, ((bits >> 14) & 0x3FFF) + 1);
        }

        if (chunk.SequenceEqual("VP8X"u8) && data.Length >= 10)
        {
            // Extended: flags (1), reserved (3), then 24-bit canvas width − 1 and height − 1.
            return new ImageSize(ReadUInt24(data[4..7]) + 1, ReadUInt24(data[7..10]) + 1);
        }

        return null;
    }

    /// <summary>Identifier (12), vkFormat (4), typeSize (4), pixelWidth (4), pixelHeight (4), little-endian.</summary>
    private static ImageSize? ReadKtx2(ReadOnlySpan<byte> head) =>
        head.Length < 28
            ? null
            : new ImageSize(BinaryPrimitives.ReadUInt32LittleEndian(head[20..24]), BinaryPrimitives.ReadUInt32LittleEndian(head[24..28]));

    /// <summary>Walks the JPEG markers after SOI until the first SOFn (C0–CF except C4, C8, CC).</summary>
    private static ImageSize? ReadJpeg(Stream content)
    {
        content.Position = 2;
        while (true)
        {
            if (content.ReadByte() != 0xFF)
            {
                return null;
            }

            var marker = content.ReadByte();
            while (marker == 0xFF)
            {
                marker = content.ReadByte(); // Fill bytes.
            }

            if (marker is -1 or 0xD9 or 0xDA)
            {
                return null; // End of file, end of image or start of scan before any frame header.
            }

            if (marker is 0x01 or 0xD8 or (>= 0xD0 and <= 0xD7))
            {
                continue; // Markers without a length.
            }

            var segment = new byte[2];
            if (content.ReadAtLeast(segment, 2, throwOnEndOfStream: false) < 2)
            {
                return null;
            }

            var length = BinaryPrimitives.ReadUInt16BigEndian(segment);
            if (length < 2)
            {
                return null;
            }

            if (marker is >= 0xC0 and <= 0xCF and not 0xC4 and not 0xC8 and not 0xCC)
            {
                var frame = new byte[5];
                if (content.ReadAtLeast(frame, 5, throwOnEndOfStream: false) < 5)
                {
                    return null;
                }

                // Sample precision (1), then height and width (big-endian).
                return new ImageSize(BinaryPrimitives.ReadUInt16BigEndian(frame.AsSpan(3, 2)), BinaryPrimitives.ReadUInt16BigEndian(frame.AsSpan(1, 2)));
            }

            content.Seek(length - 2, SeekOrigin.Current);
        }
    }

    private static long ReadUInt24(ReadOnlySpan<byte> bytes) => bytes[0] | (bytes[1] << 8) | (bytes[2] << 16);
}
