using System.Globalization;
using System.Text.Json;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// Parses the <c>proxy</c> of a <c>placements@1</c> object kind and metre values into millimetres
/// (decimal arithmetic: no floating point reaches the output, ADR 0082).
/// </summary>
internal static class PlacementProxy
{
    /// <summary>
    /// <c>{ "kind": "capsule", "radius", "height" }</c>, <c>{ "kind": "box", "size": [x, y, z] }</c>,
    /// <c>{ "kind": "sphere", "radius" }</c> or <c>{ "kind": "none" }</c>, in metres.
    /// </summary>
    /// <param name="element">The JSON value.</param>
    /// <param name="where">Its path, for messages.</param>
    /// <param name="problems">Collects the problems.</param>
    /// <returns>The proxy in millimetres (radius in x; capsule height in y; box full sizes).</returns>
    public static ProxyShape Parse(JsonElement element, string where, List<string> problems)
    {
        var kind = element.ValueKind == JsonValueKind.Object && element.TryGetProperty("kind", out var kindElement)
            && kindElement.ValueKind == JsonValueKind.String ? kindElement.GetString() : null;
        switch (kind)
        {
            case "none":
                Only(element, where, problems);
                return new ProxyShape { Kind = ProxyKind.None };
            case "sphere":
                Only(element, where, problems, "radius");
                return new ProxyShape { Kind = ProxyKind.Sphere, XMm = Length(element, "radius", where, problems) };
            case "capsule":
                Only(element, where, problems, "radius", "height");
                return new ProxyShape
                {
                    Kind = ProxyKind.Capsule,
                    XMm = Length(element, "radius", where, problems),
                    YMm = Length(element, "height", where, problems),
                };
            case "box":
                Only(element, where, problems, "size");
                return Box(element, where, problems);
            default:
                problems.Add($"{where} must be an object with kind \"none\", \"box\", \"sphere\" or \"capsule\"");
                return new ProxyShape { Kind = ProxyKind.None };
        }
    }

    /// <summary>A length in metres as millimetres (rounded half to even), 0..<paramref name="maxMm"/>.</summary>
    /// <param name="element">The JSON number.</param>
    /// <param name="where">Its path, for messages.</param>
    /// <param name="maxMm">The largest allowed value in millimetres.</param>
    /// <param name="problems">Collects the problems.</param>
    /// <returns>The value in millimetres (0 when invalid).</returns>
    public static int Millimetres(JsonElement element, string where, int maxMm, List<string> problems)
    {
        if (element.ValueKind == JsonValueKind.Number && element.TryGetDecimal(out var metres))
        {
            var mm = decimal.Round(metres * 1000m, MidpointRounding.ToEven);
            if (mm >= 0 && mm <= maxMm)
            {
                return (int)mm;
            }
        }

        problems.Add(string.Create(CultureInfo.InvariantCulture, $"{where} must be a number from 0 to {maxMm / 1000} m"));
        return 0;
    }

    private static int Length(JsonElement element, string name, string where, List<string> problems)
    {
        if (element.TryGetProperty(name, out var value))
        {
            return Millimetres(value, $"{where}.{name}", PlacementKind.MaxProxyMm, problems);
        }

        problems.Add($"{where}.{name} is missing");
        return 0;
    }

    private static ProxyShape Box(JsonElement element, string where, List<string> problems)
    {
        if (!element.TryGetProperty("size", out var size) || size.ValueKind != JsonValueKind.Array || size.GetArrayLength() != 3)
        {
            problems.Add($"{where}.size must be [x, y, z] in metres");
            return new ProxyShape { Kind = ProxyKind.Box };
        }

        return new ProxyShape
        {
            Kind = ProxyKind.Box,
            XMm = Millimetres(size[0], where + ".size[0]", PlacementKind.MaxProxyMm, problems),
            YMm = Millimetres(size[1], where + ".size[1]", PlacementKind.MaxProxyMm, problems),
            ZMm = Millimetres(size[2], where + ".size[2]", PlacementKind.MaxProxyMm, problems),
        };
    }

    private static void Only(JsonElement element, string where, List<string> problems, params string[] allowed)
    {
        foreach (var property in element.EnumerateObject())
        {
            if (property.Name != "kind" && Array.IndexOf(allowed, property.Name) < 0)
            {
                problems.Add($"{where} has the unknown field \"{property.Name}\"");
            }
        }
    }
}
