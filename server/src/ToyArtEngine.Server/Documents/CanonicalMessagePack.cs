using System.Buffers;
using System.Buffers.Binary;
using System.Security.Cryptography;
using System.Text;

namespace ToyArtEngine.Server.Documents;

/// <summary>
/// Canonical MessagePack (M04 §3.3 R2, M06 §12), byte-identical to <c>encodeDocumentBinary</c> in
/// <c>@toyart/assets</c> (reproduces <c>schemas/fixtures/document-binary.json</c>): the smallest integer
/// form for safe integers, float64 for every other number, the smallest str/array/map headers, map
/// keys sorted by UTF-16 code units. The SHA-256 of these bytes is the document's content hash.
/// </summary>
internal static class CanonicalMessagePack
{
    /// <summary>The canonical MessagePack bytes of a normalized document.</summary>
    /// <param name="document">The document.</param>
    /// <returns>The bytes.</returns>
    public static byte[] Encode(NormalizedDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);
        var writer = new ArrayBufferWriter<byte>();
        WriteMap(writer, document.Root);
        return writer.WrittenSpan.ToArray();
    }

    /// <summary>The content hash of a document: <c>"sha256-" + hex(SHA-256(canonical MessagePack))</c>.</summary>
    /// <param name="document">The document.</param>
    /// <returns>The content hash.</returns>
    public static string ContentHash(NormalizedDocument document) => HashOf(Encode(document));

    /// <summary><c>"sha256-" + lower-case hex SHA-256</c> of some bytes (also the Revision token of files).</summary>
    /// <param name="bytes">The bytes.</param>
    /// <returns>The hash text.</returns>
    public static string HashOf(ReadOnlySpan<byte> bytes) => "sha256-" + Convert.ToHexStringLower(SHA256.HashData(bytes));

    private static void WriteValue(ArrayBufferWriter<byte> writer, object? value)
    {
        switch (value)
        {
            case null:
                WriteByte(writer, 0xc0);
                break;
            case bool flag:
                WriteByte(writer, flag ? (byte)0xc3 : (byte)0xc2);
                break;
            case double number:
                WriteNumber(writer, number);
                break;
            case string text:
                WriteString(writer, text);
                break;
            case List<object?> items:
                WriteHeader(writer, items.Count, 0x90, 16, 0xdc, 0xdd);
                foreach (var item in items)
                {
                    WriteValue(writer, item);
                }

                break;
            case IReadOnlyDictionary<string, object?> record:
                WriteMap(writer, record);
                break;
            default:
                throw new ArgumentException("Not a normalized document value: " + value.GetType().Name, nameof(value));
        }
    }

    private static void WriteMap(ArrayBufferWriter<byte> writer, IReadOnlyDictionary<string, object?> record)
    {
        var keys = record.Keys.ToArray();
        Array.Sort(keys, string.CompareOrdinal);
        WriteHeader(writer, keys.Length, 0x80, 16, 0xde, 0xdf);
        foreach (var key in keys)
        {
            WriteString(writer, key);
            WriteValue(writer, record[key]);
        }
    }

    private static void WriteNumber(ArrayBufferWriter<byte> writer, double number)
    {
        if (Math.Floor(number) != number || Math.Abs(number) > DocumentNormalizer.MaxSafeInteger)
        {
            WriteByte(writer, 0xcb);
            BinaryPrimitives.WriteDoubleBigEndian(writer.GetSpan(8), number);
            writer.Advance(8);
            return;
        }

        var integer = (long)number;
        if (integer >= 0)
        {
            if (integer < 0x80)
            {
                WriteByte(writer, (byte)integer);
            }
            else if (integer < 0x100)
            {
                WriteByte(writer, 0xcc);
                WriteByte(writer, (byte)integer);
            }
            else if (integer < 0x10000)
            {
                WriteByte(writer, 0xcd);
                WriteUInt16(writer, (ushort)integer);
            }
            else if (integer < 0x100000000)
            {
                WriteByte(writer, 0xce);
                WriteUInt32(writer, (uint)integer);
            }
            else
            {
                WriteByte(writer, 0xcf);
                BinaryPrimitives.WriteUInt64BigEndian(writer.GetSpan(8), (ulong)integer);
                writer.Advance(8);
            }

            return;
        }

        if (integer >= -0x20)
        {
            WriteByte(writer, unchecked((byte)(sbyte)integer));
        }
        else if (integer >= -0x80)
        {
            WriteByte(writer, 0xd0);
            WriteByte(writer, unchecked((byte)(sbyte)integer));
        }
        else if (integer >= -0x8000)
        {
            WriteByte(writer, 0xd1);
            BinaryPrimitives.WriteInt16BigEndian(writer.GetSpan(2), (short)integer);
            writer.Advance(2);
        }
        else if (integer >= -0x80000000L)
        {
            WriteByte(writer, 0xd2);
            BinaryPrimitives.WriteInt32BigEndian(writer.GetSpan(4), (int)integer);
            writer.Advance(4);
        }
        else
        {
            WriteByte(writer, 0xd3);
            BinaryPrimitives.WriteInt64BigEndian(writer.GetSpan(8), integer);
            writer.Advance(8);
        }
    }

    private static void WriteString(ArrayBufferWriter<byte> writer, string text)
    {
        var bytes = Encoding.UTF8.GetBytes(text);
        var length = bytes.Length;
        if (length < 32)
        {
            WriteByte(writer, (byte)(0xa0 | length));
        }
        else if (length < 0x100)
        {
            WriteByte(writer, 0xd9);
            WriteByte(writer, (byte)length);
        }
        else if (length < 0x10000)
        {
            WriteByte(writer, 0xda);
            WriteUInt16(writer, (ushort)length);
        }
        else
        {
            WriteByte(writer, 0xdb);
            WriteUInt32(writer, (uint)length);
        }

        writer.Write(bytes);
    }

    /// <summary>A fix header (<paramref name="fixBase"/> | count) below <paramref name="fixLimit"/>, else a 16- or 32-bit count.</summary>
    private static void WriteHeader(ArrayBufferWriter<byte> writer, int count, byte fixBase, int fixLimit, byte header16, byte header32)
    {
        if (count < fixLimit)
        {
            WriteByte(writer, (byte)(fixBase | count));
        }
        else if (count < 0x10000)
        {
            WriteByte(writer, header16);
            WriteUInt16(writer, (ushort)count);
        }
        else
        {
            WriteByte(writer, header32);
            WriteUInt32(writer, (uint)count);
        }
    }

    private static void WriteByte(ArrayBufferWriter<byte> writer, byte value)
    {
        writer.GetSpan(1)[0] = value;
        writer.Advance(1);
    }

    private static void WriteUInt16(ArrayBufferWriter<byte> writer, ushort value)
    {
        BinaryPrimitives.WriteUInt16BigEndian(writer.GetSpan(2), value);
        writer.Advance(2);
    }

    private static void WriteUInt32(ArrayBufferWriter<byte> writer, uint value)
    {
        BinaryPrimitives.WriteUInt32BigEndian(writer.GetSpan(4), value);
        writer.Advance(4);
    }
}
