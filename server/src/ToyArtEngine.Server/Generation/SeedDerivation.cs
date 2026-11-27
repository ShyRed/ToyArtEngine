using System.Buffers;
using System.Buffers.Binary;
using System.Text;

namespace ToyArtEngine.Server.Generation;

/// <summary>
/// Hierarchical Seeds: <c>DeriveSeed(DeriveSeed(worldSeed, "chunk", cx, cz), "trees")</c>. Bit-identical
/// to <c>deriveSeed</c> in <c>@toyart/core</c>.
/// </summary>
/// <remarks>
/// The parts are encoded as little-endian 32-bit words and hashed with MurmurHash3_x86_32:
/// an integer <c>n</c> is <c>1, low32(n), high32(n)</c> (two's complement int64); a string is
/// <c>2, byteLength</c> followed by its UTF-8 bytes zero-padded to a multiple of 4.
/// </remarks>
public static class SeedDerivation
{
    /// <summary>The largest integer both TS (<c>Number.MAX_SAFE_INTEGER</c>) and C# represent exactly.</summary>
    private const long MaxSafeInteger = 9007199254740991;
    private const uint TagInteger = 1;
    private const uint TagString = 2;
    /// <summary>Strings up to this many UTF-8 bytes are encoded on the stack.</summary>
    private const int StackBufferBytes = 256;

    /// <summary>Strict UTF-8: a lone surrogate throws instead of becoming U+FFFD.</summary>
    private static readonly UTF8Encoding StrictUtf8 = new(encoderShouldEmitUTF8Identifier: false, throwOnInvalidBytes: true);

    /// <summary>MurmurHash3_x86_32 over the canonical part encoding, seeded with <paramref name="seed"/>.</summary>
    /// <param name="seed">The parent Seed (the murmur3 hash seed).</param>
    /// <param name="parts">Integers and strings that name the child stream.</param>
    /// <returns>The derived Seed.</returns>
    /// <exception cref="Diagnostics.ToyArtException">
    /// <c>TAE1301</c> for an integer outside ±(2^53 − 1); <c>TAE1302</c> for a string with a lone surrogate.
    /// </exception>
    public static uint DeriveSeed(uint seed, params ReadOnlySpan<SeedPart> parts)
    {
        var stream = new WordStream(seed);
        foreach (var part in parts)
        {
            if (part.IsText)
            {
                AppendString(ref stream, part.Text);
            }
            else
            {
                AppendInteger(ref stream, part.Integer);
            }
        }

        return stream.Finish();
    }

    private static void AppendInteger(ref WordStream stream, long value)
    {
        if (value is > MaxSafeInteger or < -MaxSafeInteger)
        {
            throw GenerationErrors.InvalidSeedPart(value);
        }

        stream.Append(TagInteger);
        stream.Append(unchecked((uint)value));
        stream.Append(unchecked((uint)(value >> 32)));
    }

    private static void AppendString(ref WordStream stream, string? text)
    {
        ArgumentNullException.ThrowIfNull(text);

        int byteCount;
        try
        {
            byteCount = StrictUtf8.GetByteCount(text);
        }
        catch (EncoderFallbackException)
        {
            throw GenerationErrors.InvalidSeedString();
        }

        byte[]? rented = null;
        Span<byte> buffer = byteCount <= StackBufferBytes
            ? stackalloc byte[StackBufferBytes]
            : (rented = ArrayPool<byte>.Shared.Rent(byteCount));
        try
        {
            var bytes = buffer[..StrictUtf8.GetBytes(text, buffer)];
            stream.Append(TagString);
            stream.Append((uint)bytes.Length);
            stream.AppendPadded(bytes);
        }
        finally
        {
            if (rented is not null)
            {
                ArrayPool<byte>.Shared.Return(rented);
            }
        }
    }

    /// <summary>Feeds whole little-endian words into MurmurHash3_x86_32 without building a buffer.</summary>
    private struct WordStream(uint seed)
    {
        private uint _hash = seed;
        private uint _byteLength;

        public void Append(uint word)
        {
            _hash = MurmurHash3.MixBlock(_hash, word);
            _byteLength += 4;
        }

        /// <summary>Appends bytes as words, zero-padding the last one.</summary>
        public void AppendPadded(ReadOnlySpan<byte> bytes)
        {
            var whole = bytes.Length / 4 * 4;
            for (var i = 0; i < whole; i += 4)
            {
                Append(BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(i, 4)));
            }

            if (whole < bytes.Length)
            {
                Span<byte> last = stackalloc byte[4];
                last.Clear();
                bytes[whole..].CopyTo(last);
                Append(BinaryPrimitives.ReadUInt32LittleEndian(last));
            }
        }

        public readonly uint Finish() => MurmurHash3.Finish(_hash, _byteLength);
    }
}
