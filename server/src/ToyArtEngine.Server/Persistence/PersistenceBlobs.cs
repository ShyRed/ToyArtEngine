using System.Buffers;
using MessagePack;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// The BLOB columns of the persistence tables (M10 contract §10.2), written and read by hand with the
/// MessagePack writer and reader structs (no serializer, Native AOT safe):
/// Component blobs and Game data as a MessagePack array of <c>[name, bytes]</c>, an inventory as an
/// array of <c>[itemId, count]</c> with one entry per slot (empty slots are <c>["", 0]</c>).
/// </summary>
internal static class PersistenceBlobs
{
    /// <summary>The most entries one blob holds (the protocol's Component and inventory limits).</summary>
    public const int MaxEntries = 4096;

    /// <summary>Encodes named byte blobs as <c>[[name, bytes], …]</c>, ordered by name for stable output.</summary>
    /// <param name="entries">Blobs by name.</param>
    /// <returns>The MessagePack bytes.</returns>
    public static byte[] EncodeNamed(IReadOnlyDictionary<string, byte[]> entries)
    {
        ArgumentNullException.ThrowIfNull(entries);
        var buffer = new ArrayBufferWriter<byte>(16);
        var writer = new MessagePackWriter(buffer);
        writer.WriteArrayHeader(entries.Count);
        foreach (var (name, bytes) in entries.OrderBy(entry => entry.Key, StringComparer.Ordinal))
        {
            writer.WriteArrayHeader(2);
            writer.Write(name);
            writer.Write(bytes);
        }

        writer.Flush();
        return buffer.WrittenSpan.ToArray();
    }

    /// <summary>Decodes <c>[[name, bytes], …]</c>.</summary>
    /// <param name="blob">The stored bytes.</param>
    /// <returns>Blobs by name.</returns>
    /// <exception cref="ToyArtException">TAE8938: the bytes are not such an array.</exception>
    public static Dictionary<string, byte[]> DecodeNamed(ReadOnlyMemory<byte> blob)
    {
        var result = new Dictionary<string, byte[]>(StringComparer.Ordinal);
        try
        {
            var reader = new MessagePackReader(blob);
            var count = ReadEntryCount(ref reader);
            for (var index = 0; index < count; index++)
            {
                RequirePair(ref reader);
                var name = reader.ReadString() ?? "";
                var bytes = reader.ReadBytes() is { } sequence ? sequence.ToArray() : [];
                result[name] = bytes;
            }

            RequireEnd(ref reader);
        }
        catch (Exception exception) when (exception is MessagePackSerializationException or EndOfStreamException or OverflowException)
        {
            throw Malformed(exception.Message);
        }

        return result;
    }

    /// <summary>Encodes an inventory as <c>[[itemId, count], …]</c>, one entry per slot.</summary>
    /// <param name="slots">The slots in order.</param>
    /// <returns>The MessagePack bytes.</returns>
    public static byte[] EncodeInventory(IReadOnlyList<InventorySlotState> slots)
    {
        ArgumentNullException.ThrowIfNull(slots);
        var buffer = new ArrayBufferWriter<byte>(16);
        var writer = new MessagePackWriter(buffer);
        writer.WriteArrayHeader(slots.Count);
        foreach (var slot in slots)
        {
            writer.WriteArrayHeader(2);
            writer.Write(slot.IsEmpty ? "" : slot.ItemId);
            writer.Write(slot.IsEmpty ? 0 : slot.Count);
        }

        writer.Flush();
        return buffer.WrittenSpan.ToArray();
    }

    /// <summary>Decodes <c>[[itemId, count], …]</c>.</summary>
    /// <param name="blob">The stored bytes.</param>
    /// <returns>The slots in order.</returns>
    /// <exception cref="ToyArtException">TAE8938: the bytes are not such an array, or a count is negative.</exception>
    public static IReadOnlyList<InventorySlotState> DecodeInventory(ReadOnlyMemory<byte> blob)
    {
        try
        {
            var reader = new MessagePackReader(blob);
            var count = ReadEntryCount(ref reader);
            var slots = new InventorySlotState[count];
            for (var index = 0; index < count; index++)
            {
                RequirePair(ref reader);
                var itemId = reader.ReadString() ?? "";
                var itemCount = reader.ReadInt32();
                if (itemCount < 0)
                {
                    throw Malformed("a negative item count");
                }

                slots[index] = itemCount == 0 || itemId.Length == 0 ? InventorySlotState.Empty : new InventorySlotState(itemId, itemCount);
            }

            RequireEnd(ref reader);
            return slots;
        }
        catch (Exception exception) when (exception is MessagePackSerializationException or EndOfStreamException or OverflowException)
        {
            throw Malformed(exception.Message);
        }
    }

    private static int ReadEntryCount(ref MessagePackReader reader)
    {
        var count = reader.ReadArrayHeader();
        if (count > MaxEntries)
        {
            throw Malformed($"{count} entries (at most {MaxEntries})");
        }

        return count;
    }

    private static void RequirePair(ref MessagePackReader reader)
    {
        if (reader.ReadArrayHeader() != 2)
        {
            throw Malformed("an entry that is not a pair");
        }
    }

    private static void RequireEnd(ref MessagePackReader reader)
    {
        if (!reader.End)
        {
            throw Malformed("bytes after the array");
        }
    }

    private static ToyArtException Malformed(string problem) =>
        ServerErrors.PersistenceLoadFailed("A stored blob", problem);
}
