using System.Globalization;
using System.Text.Json;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>Where a <c>placements@1</c> object kind may stand (M12 contract §8.3).</summary>
internal enum PlacementWhere
{
    /// <summary>Anywhere inside the margin.</summary>
    Anywhere,

    /// <summary>On a room floor cell of the layout.</summary>
    Rooms,

    /// <summary>On a corridor or door cell of the layout.</summary>
    Corridors,

    /// <summary>On no layout cell.</summary>
    Outside,

    /// <summary>In the layout's start room (the first spawn point).</summary>
    StartRoom,
}

/// <summary>One object kind of <c>placements@1</c>, with lengths in millimetres.</summary>
/// <param name="Type">The gameplay type, e.g. "tree".</param>
/// <param name="Recipe">The cosmetic visual Recipe, "" for none.</param>
/// <param name="CountMin">Smallest count.</param>
/// <param name="CountMax">Largest count (equal to <paramref name="CountMin"/> for a fixed count).</param>
/// <param name="Proxy">The proxy shape (each object gets a copy).</param>
/// <param name="SpacingMm">Centre distance kept from every accepted object.</param>
/// <param name="Where">Where it may stand.</param>
/// <param name="Loot">The loot table id, "" for none.</param>
internal sealed record PlacementKind(
    string Type, string Recipe, int CountMin, int CountMax, ProxyShape Proxy, long SpacingMm, PlacementWhere Where, string Loot)
{
    /// <summary>Largest proxy size in mm (64 m).</summary>
    public const int MaxProxyMm = 64000;

    /// <summary>The radius of the proxy's footprint on the ground in mm (0 for none).</summary>
    public long FootprintMm => Footprint(Proxy);

    /// <summary>The radius of a proxy's footprint: sphere and capsule radius, half the box diagonal (rounded up).</summary>
    /// <param name="proxy">The proxy.</param>
    /// <returns>The radius in millimetres.</returns>
    public static long Footprint(ProxyShape proxy) => proxy.Kind switch
    {
        ProxyKind.Sphere or ProxyKind.Capsule => proxy.XMm,
        ProxyKind.Box => BuiltInMath.CeilDiv(IntGeometry.Isqrt(((long)proxy.XMm * proxy.XMm) + ((long)proxy.ZMm * proxy.ZMm)) + 1, 2),
        _ => 0,
    };

    /// <summary>Parses one entry of the <c>objects</c> param; adds every problem to <paramref name="problems"/>.</summary>
    /// <param name="element">The JSON object.</param>
    /// <param name="index">Its index, for messages.</param>
    /// <param name="hasLayout">Whether the step reads a layout.</param>
    /// <param name="problems">Collects the problems.</param>
    /// <returns>The kind, or null when it has problems.</returns>
    public static PlacementKind? Parse(JsonElement element, int index, bool hasLayout, List<string> problems)
    {
        var where = string.Create(CultureInfo.InvariantCulture, $"objects[{index}]");
        if (element.ValueKind != JsonValueKind.Object)
        {
            problems.Add($"{where} is not an object");
            return null;
        }

        var before = problems.Count;
        foreach (var property in element.EnumerateObject())
        {
            if (property.Name is not ("type" or "recipe" or "count" or "proxy" or "spacing" or "where" or "loot"))
            {
                problems.Add($"{where} has the unknown field \"{property.Name}\"");
            }
        }

        var type = Text(element, "type", null, 32, where, problems);
        var recipe = Text(element, "recipe", "", 128, where, problems);
        var loot = Text(element, "loot", "", 64, where, problems);
        var (countMin, countMax) = Count(element, where, problems);
        var proxy = element.TryGetProperty("proxy", out var proxyElement)
            ? PlacementProxy.Parse(proxyElement, where + ".proxy", problems)
            : new ProxyShape { Kind = ProxyKind.None };
        var spacing = element.TryGetProperty("spacing", out var spacingElement)
            ? PlacementProxy.Millimetres(spacingElement, where + ".spacing", MaxProxyMm, problems)
            : 1000;
        var placeWhere = ParseWhere(element, hasLayout, where, problems);
        return problems.Count == before
            ? new PlacementKind(type, recipe, countMin, countMax, proxy, spacing, placeWhere, loot)
            : null;
    }

    private static string Text(JsonElement element, string name, string? fallback, int maxLength, string where, List<string> problems)
    {
        if (!element.TryGetProperty(name, out var value))
        {
            if (fallback is null)
            {
                problems.Add($"{where}.{name} is missing");
            }

            return fallback ?? "";
        }

        var text = value.ValueKind == JsonValueKind.String ? value.GetString() ?? "" : null;
        if (text is null || text.Length > maxLength || (fallback is null && text.Length == 0))
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"{where}.{name} must be a string of 1 to {maxLength} characters"));
            return "";
        }

        return text;
    }

    private static (int Min, int Max) Count(JsonElement element, string where, List<string> problems)
    {
        if (!element.TryGetProperty("count", out var count))
        {
            problems.Add($"{where}.count is missing");
            return (0, 0);
        }

        if (count.ValueKind == JsonValueKind.Number && count.TryGetInt32(out var fixedCount) && fixedCount >= 0)
        {
            return (fixedCount, fixedCount);
        }

        if (count.ValueKind == JsonValueKind.Array && count.GetArrayLength() == 2
            && count[0].ValueKind == JsonValueKind.Number && count[0].TryGetInt32(out var min)
            && count[1].ValueKind == JsonValueKind.Number && count[1].TryGetInt32(out var max)
            && min >= 0 && min <= max)
        {
            return (min, max);
        }

        problems.Add($"{where}.count must be a whole number ≥ 0 or a [min, max] pair with 0 ≤ min ≤ max");
        return (0, 0);
    }

    private static PlacementWhere ParseWhere(JsonElement element, bool hasLayout, string where, List<string> problems)
    {
        if (!element.TryGetProperty("where", out var value))
        {
            return PlacementWhere.Anywhere;
        }

        PlacementWhere? parsed = value.ValueKind == JsonValueKind.String ? value.GetString() switch
        {
            "anywhere" => PlacementWhere.Anywhere,
            "rooms" => PlacementWhere.Rooms,
            "corridors" => PlacementWhere.Corridors,
            "outside" => PlacementWhere.Outside,
            _ => null,
        } : null;
        if (parsed is null)
        {
            problems.Add($"{where}.where must be \"anywhere\", \"rooms\", \"corridors\" or \"outside\"");
            return PlacementWhere.Anywhere;
        }

        if (!hasLayout && parsed is PlacementWhere.Rooms or PlacementWhere.Corridors)
        {
            problems.Add($"{where}.where \"{value.GetString()}\" needs the layout param");
        }

        return parsed.Value;
    }
}
