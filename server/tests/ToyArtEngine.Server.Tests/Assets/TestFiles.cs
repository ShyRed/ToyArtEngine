using System.Buffers.Binary;
using System.Net.Http.Headers;
using System.Text;
using Xunit;

namespace ToyArtEngine.Server.Tests.Assets;

/// <summary>
/// Minimal upload files built in memory: valid headers of every texture format (pixel data is not
/// validated, §11.2), GLB and glTF meshes, and an upload helper.
/// </summary>
internal static class TestFiles
{
    /// <summary>A PNG signature and IHDR chunk of the given size.</summary>
    public static byte[] Png(uint width, uint height)
    {
        var bytes = new byte[33];
        new byte[] { 0x89, 0x50, 0x4E, 0x47, 0x0D, 0x0A, 0x1A, 0x0A, 0, 0, 0, 13 }.CopyTo(bytes, 0);
        "IHDR"u8.CopyTo(bytes.AsSpan(12));
        BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(16), width);
        BinaryPrimitives.WriteUInt32BigEndian(bytes.AsSpan(20), height);
        bytes[24] = 8; // Bit depth; colour type and the rest stay 0; the CRC is not checked.
        return bytes;
    }

    /// <summary>A JPEG with an APP0 segment before its SOF0 frame header.</summary>
    public static byte[] Jpeg(ushort width, ushort height)
    {
        var bytes = new List<byte> { 0xFF, 0xD8, 0xFF, 0xE0, 0x00, 0x10 };
        bytes.AddRange("JFIF\0"u8.ToArray());
        bytes.AddRange(new byte[] { 1, 1, 0, 0, 1, 0, 1, 0, 0 });
        bytes.AddRange(new byte[] { 0xFF, 0xC0, 0x00, 0x11, 8, (byte)(height >> 8), (byte)height, (byte)(width >> 8), (byte)width, 3 });
        bytes.AddRange(new byte[9]);
        bytes.AddRange(new byte[] { 0xFF, 0xD9 });
        return [.. bytes];
    }

    /// <summary>A lossless WebP (VP8L) header.</summary>
    public static byte[] WebPLossless(uint width, uint height)
    {
        var data = new byte[5];
        data[0] = 0x2F;
        BinaryPrimitives.WriteUInt32LittleEndian(data.AsSpan(1), (width - 1) | ((height - 1) << 14));
        return Riff("VP8L", data);
    }

    /// <summary>A lossy WebP (VP8) header.</summary>
    public static byte[] WebPLossy(ushort width, ushort height)
    {
        var data = new byte[10];
        data[3] = 0x9D;
        data[4] = 0x01;
        data[5] = 0x2A;
        BinaryPrimitives.WriteUInt16LittleEndian(data.AsSpan(6), width);
        BinaryPrimitives.WriteUInt16LittleEndian(data.AsSpan(8), height);
        return Riff("VP8 ", data);
    }

    /// <summary>An extended WebP (VP8X) header.</summary>
    public static byte[] WebPExtended(uint width, uint height)
    {
        var data = new byte[10];
        data[4] = (byte)(width - 1);
        data[5] = (byte)((width - 1) >> 8);
        data[6] = (byte)((width - 1) >> 16);
        data[7] = (byte)(height - 1);
        data[8] = (byte)((height - 1) >> 8);
        data[9] = (byte)((height - 1) >> 16);
        return Riff("VP8X", data);
    }

    /// <summary>A KTX2 header (80 bytes) of the given size.</summary>
    public static byte[] Ktx2(uint width, uint height)
    {
        var bytes = new byte[80];
        new byte[] { 0xAB, 0x4B, 0x54, 0x58, 0x20, 0x32, 0x30, 0xBB, 0x0D, 0x0A, 0x1A, 0x0A }.CopyTo(bytes, 0);
        BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(20), width);
        BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(24), height);
        return bytes;
    }

    /// <summary>glTF JSON with one buffer (12 bytes of <paramref name="bufferUri"/>, or the BIN chunk when null), one view and one accessor.</summary>
    public static string GltfJson(string? bufferUri, int accessorCount = 1, string? imageUri = null)
    {
        var uri = bufferUri is null ? "" : ",\"uri\":\"" + bufferUri + "\"";
        var images = imageUri is null ? "" : ",\"images\":[{\"uri\":\"" + imageUri + "\"}]";
        return "{\"asset\":{\"version\":\"2.0\"},\"buffers\":[{\"byteLength\":12" + uri + "}],"
            + "\"bufferViews\":[{\"buffer\":0,\"byteLength\":12}],"
            + "\"accessors\":[{\"bufferView\":0,\"componentType\":5126,\"count\":" + accessorCount + ",\"type\":\"VEC3\"}]" + images + "}";
    }

    /// <summary>A data: URI of 12 zero bytes.</summary>
    public static string DataUri => "data:application/octet-stream;base64," + Convert.ToBase64String(new byte[12]);

    /// <summary>A GLB with a JSON chunk and an optional BIN chunk (both padded to 4 bytes).</summary>
    public static byte[] Glb(string json, byte[]? bin)
    {
        var jsonBytes = Encoding.UTF8.GetBytes(json).ToList();
        while (jsonBytes.Count % 4 != 0)
        {
            jsonBytes.Add((byte)' ');
        }

        var binBytes = bin?.ToList();
        while (binBytes is not null && binBytes.Count % 4 != 0)
        {
            binBytes.Add(0);
        }

        var total = 12 + 8 + jsonBytes.Count + (binBytes is null ? 0 : 8 + binBytes.Count);
        var bytes = new List<byte>();
        bytes.AddRange("glTF"u8.ToArray());
        bytes.AddRange(UInt32(2));
        bytes.AddRange(UInt32((uint)total));
        bytes.AddRange(UInt32((uint)jsonBytes.Count));
        bytes.AddRange("JSON"u8.ToArray());
        bytes.AddRange(jsonBytes);
        if (binBytes is not null)
        {
            bytes.AddRange(UInt32((uint)binBytes.Count));
            bytes.AddRange("BIN\0"u8.ToArray());
            bytes.AddRange(binBytes);
        }

        return [.. bytes];
    }

    /// <summary>A unique, valid upload file name with this extension.</summary>
    public static string NewFileName(string extension) => "up-" + Guid.NewGuid().ToString("N")[..12] + "." + extension;

    /// <summary><c>POST</c> an upload to the test Project.</summary>
    public static async Task<HttpResponseMessage> UploadAsync(HttpClient client, string? fileName, HttpContent content, string? assetId = null)
    {
        using var request = new HttpRequestMessage(HttpMethod.Post, "/api/projects/test/assets") { Content = content };
        if (fileName is not null)
        {
            request.Headers.Add("X-ToyArt-File-Name", fileName);
        }

        if (assetId is not null)
        {
            request.Headers.Add("X-ToyArt-Asset-Id", assetId);
        }

        content.Headers.ContentType ??= new MediaTypeHeaderValue("application/octet-stream");
        return await client.SendAsync(request, TestContext.Current.CancellationToken);
    }

    /// <summary><c>POST</c> upload bytes.</summary>
    public static Task<HttpResponseMessage> UploadAsync(HttpClient client, string? fileName, byte[] bytes, string? assetId = null) =>
        UploadAsync(client, fileName, new ByteArrayContent(bytes), assetId);

    private static byte[] Riff(string chunk, byte[] data)
    {
        var bytes = new byte[20 + data.Length];
        "RIFF"u8.CopyTo(bytes);
        BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(4), (uint)(bytes.Length - 8));
        "WEBP"u8.CopyTo(bytes.AsSpan(8));
        Encoding.ASCII.GetBytes(chunk).CopyTo(bytes, 12);
        BinaryPrimitives.WriteUInt32LittleEndian(bytes.AsSpan(16), (uint)data.Length);
        data.CopyTo(bytes, 20);
        return bytes;
    }

    private static byte[] UInt32(uint value)
    {
        var bytes = new byte[4];
        BinaryPrimitives.WriteUInt32LittleEndian(bytes, value);
        return bytes;
    }
}

/// <summary>A read-only, unseekable stream of zeros (a chunked body of a given length).</summary>
/// <param name="length">How many bytes it yields.</param>
internal sealed class ZeroStream(long length) : Stream
{
    private long _remaining = length;

    public override bool CanRead => true;

    public override bool CanSeek => false;

    public override bool CanWrite => false;

    public override long Length => throw new NotSupportedException();

    public override long Position { get => throw new NotSupportedException(); set => throw new NotSupportedException(); }

    public override int Read(byte[] buffer, int offset, int count)
    {
        var read = (int)Math.Min(count, _remaining);
        Array.Clear(buffer, offset, read);
        _remaining -= read;
        return read;
    }

    public override void Flush()
    {
    }

    public override long Seek(long offset, SeekOrigin origin) => throw new NotSupportedException();

    public override void SetLength(long value) => throw new NotSupportedException();

    public override void Write(byte[] buffer, int offset, int count) => throw new NotSupportedException();
}
