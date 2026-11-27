using System.Buffers.Binary;
using System.Numerics;

namespace ToyArtEngine.Server.Generation;

/// <summary>
/// MurmurHash3_x86_32, bit-identical to <c>murmur3</c> in <c>@toyart/core</c> (shared vectors in
/// <c>packages/core/src/random/random_vectors.v1.json</c>).
/// </summary>
public static class MurmurHash3
{
    private const uint C1 = 0xcc9e2d51;
    private const uint C2 = 0x1b873593;

    /// <summary>Hashes <paramref name="bytes"/> with the standard MurmurHash3_x86_32.</summary>
    /// <param name="bytes">The input bytes.</param>
    /// <param name="seed">The hash seed.</param>
    /// <returns>The 32-bit hash.</returns>
    public static uint Hash32(ReadOnlySpan<byte> bytes, uint seed)
    {
        var hash = seed;
        var blockCount = bytes.Length / 4;
        for (var i = 0; i < blockCount; i++)
        {
            hash = MixBlock(hash, BinaryPrimitives.ReadUInt32LittleEndian(bytes.Slice(i * 4, 4)));
        }

        // The 1 to 3 trailing bytes are scrambled like a block but not rotated into the hash.
        var tail = bytes[(blockCount * 4)..];
        if (tail.Length > 0)
        {
            uint k = tail[0];
            if (tail.Length > 1)
            {
                k |= (uint)tail[1] << 8;
            }

            if (tail.Length > 2)
            {
                k |= (uint)tail[2] << 16;
            }

            hash ^= ScrambleBlock(k);
        }

        return Finish(hash, (uint)bytes.Length);
    }

    /// <summary>The murmur3 32-bit finalizer (a bijection on <see cref="uint"/>).</summary>
    internal static uint FMix32(uint h)
    {
        unchecked
        {
            h ^= h >> 16;
            h *= 0x85ebca6b;
            h ^= h >> 13;
            h *= 0xc2b2ae35;
            h ^= h >> 16;
            return h;
        }
    }

    /// <summary>Mixes one little-endian 4-byte block into the running hash.</summary>
    internal static uint MixBlock(uint hash, uint block)
    {
        unchecked
        {
            hash ^= ScrambleBlock(block);
            hash = BitOperations.RotateLeft(hash, 13);
            return (hash * 5) + 0xe6546b64;
        }
    }

    /// <summary>Folds in the total byte length and applies <see cref="FMix32"/>.</summary>
    internal static uint Finish(uint hash, uint byteLength) => FMix32(hash ^ byteLength);

    private static uint ScrambleBlock(uint k)
    {
        unchecked
        {
            k *= C1;
            k = BitOperations.RotateLeft(k, 15);
            return k * C2;
        }
    }
}
