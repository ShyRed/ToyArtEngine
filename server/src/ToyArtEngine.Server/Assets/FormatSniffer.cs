using System.Buffers.Binary;
using System.Text;
using System.Text.Json;

namespace ToyArtEngine.Server.Assets;

/// <summary>The sniffed format of an upload, or what was detected instead.</summary>
/// <param name="Format">The allowed format, or null when the content is not one.</param>
/// <param name="Detected">What the content is, for the TAE8802 message (e.g. "a Windows executable").</param>
internal sealed record SniffResult(UploadFormat? Format, string Detected);

/// <summary>
/// Step 2 of upload validation (§11.2): the format from the content's first bytes (magic numbers),
/// never from the file name. PNG, JPEG, WebP, KTX2, GLB (version 2) and glTF JSON (optional BOM and
/// whitespace, then <c>{</c>, the whole body parses and <c>asset.version</c> starts with <c>2.</c>) are
/// allowed; executables, archives, documents, markup, audio and anything unknown are named and refused.
/// </summary>
internal static class FormatSniffer
{
    /// <summary>How many leading bytes the magic-number checks look at.</summary>
    public const int HeadLength = 64;

    private static readonly byte[] PngSignature = [0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A];
    private static readonly byte[] Ktx2Identifier = [0xAB, 0x4B, 0x54, 0x58, 0x20, 0x32, 0x30, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A];

    /// <summary>Sniffs a whole upload (a seekable stream positioned anywhere; it is rewound).</summary>
    /// <param name="content">The upload.</param>
    /// <returns>The format, or what was detected.</returns>
    public static SniffResult Sniff(Stream content)
    {
        ArgumentNullException.ThrowIfNull(content);
        content.Position = 0;
        var head = new byte[HeadLength];
        var length = content.ReadAtLeast(head, HeadLength, throwOnEndOfStream: false);
        var bytes = head.AsSpan(0, length);
        if (length == 0)
        {
            return new SniffResult(null, "an empty file");
        }

        var binary = SniffBinary(bytes);
        if (binary is not null)
        {
            return binary;
        }

        return SniffText(bytes, content);
    }

    private static SniffResult? SniffBinary(ReadOnlySpan<byte> bytes)
    {
        if (bytes.StartsWith(PngSignature))
        {
            return Allowed(UploadFormat.Png);
        }

        if (bytes.StartsWith((ReadOnlySpan<byte>)[0xFF, 0xD8, 0xFF]))
        {
            return Allowed(UploadFormat.Jpeg);
        }

        if (bytes.Length >= 12 && bytes.StartsWith("RIFF"u8))
        {
            var form = bytes[8..12];
            return form.SequenceEqual("WEBP"u8) ? Allowed(UploadFormat.WebP)
                : form.SequenceEqual("WAVE"u8) ? Refused("WAV audio")
                : form.SequenceEqual("AVI "u8) ? Refused("an AVI video")
                : Refused("a RIFF file that is not WebP");
        }

        if (bytes.StartsWith(Ktx2Identifier))
        {
            return Allowed(UploadFormat.Ktx2);
        }

        if (bytes.StartsWith("glTF"u8))
        {
            return bytes.Length >= 8 && BinaryPrimitives.ReadUInt32LittleEndian(bytes[4..8]) == 2
                ? Allowed(UploadFormat.Glb)
                : Refused("a binary glTF that is not version 2");
        }

        return SniffRefusedBinary(bytes);
    }

    private static SniffResult? SniffRefusedBinary(ReadOnlySpan<byte> bytes)
    {
        (byte[] Magic, string Name)[] known =
        [
            ("MZ"u8.ToArray(), "a Windows executable (MZ)"),
            ([0x7F, 0x45, 0x4C, 0x46], "an ELF executable"),
            ([0xFE, 0xED, 0xFA, 0xCE], "a Mach-O executable"),
            ([0xFE, 0xED, 0xFA, 0xCF], "a Mach-O executable"),
            ([0xCE, 0xFA, 0xED, 0xFE], "a Mach-O executable"),
            ([0xCF, 0xFA, 0xED, 0xFE], "a Mach-O executable"),
            ([0xCA, 0xFE, 0xBA, 0xBE], "a Mach-O universal executable or Java class"),
            ("#!"u8.ToArray(), "a script (#!)"),
            ([0x50, 0x4B, 0x03, 0x04], "a ZIP archive"),
            ([0x50, 0x4B, 0x05, 0x06], "a ZIP archive"),
            ([0x1F, 0x8B], "a gzip archive"),
            ([0x37, 0x7A, 0xBC, 0xAF, 0x27, 0x1C], "a 7z archive"),
            ("Rar!"u8.ToArray(), "a RAR archive"),
            ([0x42, 0x5A, 0x68], "a bzip2 archive"),
            ([0xFD, 0x37, 0x7A, 0x58, 0x5A, 0x00], "an xz archive"),
            ("%PDF"u8.ToArray(), "a PDF document"),
            ("GIF87a"u8.ToArray(), "a GIF image"),
            ("GIF89a"u8.ToArray(), "a GIF image"),
            ("BM"u8.ToArray(), "a BMP image"),
            ("ID3"u8.ToArray(), "MP3 audio"),
            ("OggS"u8.ToArray(), "Ogg audio"),
            ("fLaC"u8.ToArray(), "FLAC audio"),
            ("MThd"u8.ToArray(), "a MIDI file"),
            ([0x00, 0x61, 0x73, 0x6D], "a WebAssembly module"),
        ];
        foreach (var (magic, name) in known)
        {
            if (bytes.StartsWith(magic))
            {
                return Refused(name);
            }
        }

        if (bytes.Length >= 12 && bytes[4..8].SequenceEqual("ftyp"u8))
        {
            return Refused("an MP4/QuickTime media file");
        }

        return null;
    }

    private static SniffResult SniffText(ReadOnlySpan<byte> head, Stream content)
    {
        var text = head.StartsWith((ReadOnlySpan<byte>)[0xEF, 0xBB, 0xBF]) ? head[3..] : head;
        var start = 0;
        while (start < text.Length && text[start] is (byte)' ' or (byte)'\t' or (byte)'\r' or (byte)'\n')
        {
            start++;
        }

        text = text[start..];
        if (text.StartsWith("{"u8))
        {
            return IsGltfJson(content) ? Allowed(UploadFormat.Gltf) : Refused("JSON that is not glTF 2.0");
        }

        if (text.StartsWith("<"u8))
        {
#pragma warning disable CA1308 // Markup sniffing compares lower-case ASCII.
            var markup = Encoding.ASCII.GetString(text).ToLowerInvariant();
#pragma warning restore CA1308
            return markup.Contains("<svg", StringComparison.Ordinal) ? Refused("an SVG image")
                : markup.Contains("<!doctype html", StringComparison.Ordinal) || markup.Contains("<html", StringComparison.Ordinal) ? Refused("an HTML document")
                : markup.StartsWith("<?xml", StringComparison.Ordinal) ? Refused("an XML document")
                : Refused("markup (HTML or XML)");
        }

        return Refused("an unknown format");
    }

    /// <summary>The whole body parses as JSON whose <c>asset.version</c> starts with "2.".</summary>
    private static bool IsGltfJson(Stream content)
    {
        content.Position = 0;
        try
        {
            using var json = JsonDocument.Parse(content);
            return json.RootElement.ValueKind == JsonValueKind.Object
                && json.RootElement.TryGetProperty("asset", out var asset)
                && asset.ValueKind == JsonValueKind.Object
                && asset.TryGetProperty("version", out var version)
                && version.ValueKind == JsonValueKind.String
                && version.GetString()!.StartsWith("2.", StringComparison.Ordinal);
        }
        catch (JsonException)
        {
            return false;
        }
    }

    private static SniffResult Allowed(UploadFormat format) => new(format, UploadFormatInfo.Of(format).Name);

    private static SniffResult Refused(string detected) => new(null, detected);
}
