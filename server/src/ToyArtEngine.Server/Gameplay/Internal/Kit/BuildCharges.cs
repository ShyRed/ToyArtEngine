using System.Buffers;
using System.Text.Json;
using ToyArtEngine.Server.Persistence;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>What a Player's build was charged: its <see cref="BuildContext.What"/> and the <c>AddBuildable</c> cost at that time.</summary>
/// <param name="What">The <see cref="BuildContext.What"/> of the build.</param>
/// <param name="Cost">The items and counts; empty for a free build.</param>
internal sealed record BuildCharge(string What, IReadOnlyList<(string ItemId, int Count)> Cost);

/// <summary>
/// The charge record of a Player's build (M16 contract §18.3, §18.4, invariant 5): stored with its
/// Edit op as the reserved entry <see cref="EditOpPayloads.ChargedEntry"/> when <c>BuildPlace</c> or
/// <c>EditKitPiece</c> charges it, and read back when it is removed. A removal refunds exactly the
/// recorded charge, and nothing for an op without one (Rule Handler and editor placements), so no
/// removal creates items that nobody paid, whatever the client names or the price is now.
/// </summary>
internal static class BuildCharges
{
    /// <summary>The charge of a build of <paramref name="what"/> under the current <c>AddBuildable</c> costs.</summary>
    /// <param name="registry">The Game's registrations.</param>
    /// <param name="what">The <see cref="BuildContext.What"/>.</param>
    /// <returns>The charge.</returns>
    public static BuildCharge For(GameplayRegistry registry, string what)
    {
        ArgumentNullException.ThrowIfNull(registry);
        return new BuildCharge(what, registry.Buildables.TryGetValue(what, out var cost) ? cost : []);
    }

    /// <summary>The reserved op entry that records <paramref name="charge"/>.</summary>
    /// <param name="charge">The charge.</param>
    /// <returns>The entry as an op's Component map.</returns>
    public static Dictionary<string, byte[]> Entry(BuildCharge charge) =>
        new(StringComparer.Ordinal) { [EditOpPayloads.ChargedEntry] = Encode(charge) };

    /// <summary>The charge recorded with an op; null when it has none or the entry does not decode.</summary>
    /// <param name="op">The op that placed the build.</param>
    /// <returns>The charge.</returns>
    public static BuildCharge? Of(EditOperation op)
    {
        ArgumentNullException.ThrowIfNull(op);
        return op.Components.TryGetValue(EditOpPayloads.ChargedEntry, out var bytes) ? Decode(bytes) : null;
    }

    /// <summary>UTF-8 JSON: <c>{"what":"…","cost":[["item",count],…]}</c>.</summary>
    /// <param name="charge">The charge.</param>
    /// <returns>The bytes.</returns>
    public static byte[] Encode(BuildCharge charge)
    {
        ArgumentNullException.ThrowIfNull(charge);
        var buffer = new ArrayBufferWriter<byte>();
        using (var writer = new Utf8JsonWriter(buffer))
        {
            writer.WriteStartObject();
            writer.WriteString("what", charge.What);
            writer.WriteStartArray("cost");
            foreach (var (itemId, count) in charge.Cost)
            {
                writer.WriteStartArray();
                writer.WriteStringValue(itemId);
                writer.WriteNumberValue(count);
                writer.WriteEndArray();
            }

            writer.WriteEndArray();
            writer.WriteEndObject();
        }

        return buffer.WrittenSpan.ToArray();
    }

    /// <summary>Reads <see cref="Encode"/>'s bytes; null when they are not a charge.</summary>
    /// <param name="bytes">The bytes.</param>
    /// <returns>The charge.</returns>
    public static BuildCharge? Decode(byte[] bytes)
    {
        ArgumentNullException.ThrowIfNull(bytes);
        try
        {
            using var document = JsonDocument.Parse(bytes);
            var root = document.RootElement;
            if (root.ValueKind != JsonValueKind.Object || KitJson.String(root, "what") is not { } what
                || !root.TryGetProperty("cost", out var list) || list.ValueKind != JsonValueKind.Array)
            {
                return null;
            }

            var cost = new List<(string ItemId, int Count)>();
            foreach (var entry in list.EnumerateArray())
            {
                if (entry.ValueKind != JsonValueKind.Array || entry.GetArrayLength() != 2 || entry[0].ValueKind != JsonValueKind.String
                    || entry[1].ValueKind != JsonValueKind.Number || !entry[1].TryGetInt32(out var count) || count < 1)
                {
                    return null;
                }

                cost.Add((entry[0].GetString()!, count));
            }

            return new BuildCharge(what, cost);
        }
        catch (JsonException)
        {
            return null;
        }
    }
}
