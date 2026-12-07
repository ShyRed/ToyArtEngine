using System.Buffers;
using MessagePack;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.Persistence;

/// <summary>
/// The terrain and Kit Piece payloads of stored Edit ops (M13 contract §13.6): <c>edit_ops</c> gains
/// no column, so a <c>terrain</c> op stores its <see cref="TerrainEditDelta"/> and a <c>kitPiece</c> op
/// its <see cref="KitPieceEdit"/> in <c>components</c> as the entry <c>["$terrain", bytes]</c> or
/// <c>["$kitPiece", bytes]</c>, encoded with the protocol's generated formatters. Component names
/// starting with <c>$</c> are reserved for the engine.
/// </summary>
internal static class EditOpPayloads
{
    /// <summary>The reserved entry name of a terrain op's delta.</summary>
    public const string TerrainEntry = "$terrain";

    /// <summary>The reserved entry name of a Kit Piece op's cell.</summary>
    public const string KitPieceEntry = "$kitPiece";

    /// <summary>
    /// The reserved entry name of a place op made by <c>BuildPlace</c> (M16 §18.3): the building
    /// Account id in UTF-8. Stored with the op, never sent to clients nor set on the Entity (Component
    /// names never start with <c>$</c>); <c>BuildRemove</c> removes only Entities that carry it.
    /// </summary>
    public const string BuiltByEntry = "$builtBy";

    /// <summary>
    /// The reserved entry name of what a Player's build was charged (M16 §18.3): the <c>What</c> and
    /// the <c>AddBuildable</c> cost at the time, on the <c>place</c> op of <c>BuildPlace</c> and the
    /// <c>kitPiece</c> op of <c>EditKitPiece</c> (<c>BuildCharges</c>). A removal refunds exactly
    /// this, and nothing for an op without it. Stored with the op, never sent to clients.
    /// </summary>
    public const string ChargedEntry = "$charged";

    /// <summary>The Component blobs to store for <paramref name="op"/>: its own, plus its terrain or Kit Piece entry.</summary>
    /// <param name="op">The op.</param>
    /// <returns>The entries by name.</returns>
    public static IReadOnlyDictionary<string, byte[]> ToStored(EditOperation op)
    {
        ArgumentNullException.ThrowIfNull(op);
        if (op.Terrain is null && op.KitPiece is null)
        {
            return op.Components;
        }

        var entries = new Dictionary<string, byte[]>(op.Components, StringComparer.Ordinal);
        if (op.Terrain is { } terrain)
        {
            entries[TerrainEntry] = Encode(terrain);
        }

        if (op.KitPiece is { } kitPiece)
        {
            entries[KitPieceEntry] = Encode(kitPiece);
        }

        return entries;
    }

    /// <summary>The op read back: the reserved entries become <see cref="EditOperation.Terrain"/> and <see cref="EditOperation.KitPiece"/>.</summary>
    /// <param name="op">The op with every stored entry in <see cref="EditOperation.Components"/>.</param>
    /// <returns>The op with only its Component blobs left in <see cref="EditOperation.Components"/>.</returns>
    /// <exception cref="ToyArtException">TAE8938 when a reserved entry does not decode.</exception>
    public static EditOperation FromStored(EditOperation op)
    {
        ArgumentNullException.ThrowIfNull(op);
        if (!op.Components.ContainsKey(TerrainEntry) && !op.Components.ContainsKey(KitPieceEntry))
        {
            return op;
        }

        var components = new Dictionary<string, byte[]>(op.Components, StringComparer.Ordinal);
        TerrainEditDelta? terrain = null;
        KitPieceEdit? kitPiece = null;
        if (components.Remove(TerrainEntry, out var terrainBytes))
        {
            terrain = Decode<TerrainEditDelta>(terrainBytes, op);
        }

        if (components.Remove(KitPieceEntry, out var kitPieceBytes))
        {
            kitPiece = Decode<KitPieceEdit>(kitPieceBytes, op);
        }

        return op with { Components = components, Terrain = terrain, KitPiece = kitPiece };
    }

    /// <summary>Encodes one protocol struct with its generated formatter.</summary>
    /// <typeparam name="T">The struct type.</typeparam>
    /// <param name="value">The value.</param>
    /// <returns>The MessagePack bytes.</returns>
    public static byte[] Encode<T>(T value)
    {
        var buffer = new ArrayBufferWriter<byte>(64);
        var writer = new MessagePackWriter(buffer);
        ProtocolCodec.Options.Resolver.GetFormatterWithVerify<T>().Serialize(ref writer, value, ProtocolCodec.Options);
        writer.Flush();
        return buffer.WrittenSpan.ToArray();
    }

    private static T Decode<T>(byte[] bytes, EditOperation op)
    {
        try
        {
            var reader = new MessagePackReader(bytes);
            return ProtocolCodec.Options.Resolver.GetFormatterWithVerify<T>().Deserialize(ref reader, ProtocolCodec.Options);
        }
        catch (Exception exception) when (exception is MessagePackSerializationException or EndOfStreamException or OverflowException)
        {
            throw ServerErrors.PersistenceLoadFailed($"The Edit op {op.Seq} of Chunk {op.Chunk}", $"its {typeof(T).Name} does not decode: {exception.Message}");
        }
    }
}
