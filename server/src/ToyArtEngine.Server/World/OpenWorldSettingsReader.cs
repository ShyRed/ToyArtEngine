using System.Globalization;
using System.Text.Json;

namespace ToyArtEngine.Server.World;

/// <summary>
/// Reads a Level's <c>settings.openWorld</c> (M13 contract §4) with the format rules of TAE7503:
/// ring radii 0..16 in non-decreasing order, integer bounds with min ≤ max that contain the home
/// Chunk, a finite sea level, and a Level Recipe. Missing values take their defaults.
/// </summary>
internal static class OpenWorldSettingsReader
{
    /// <summary>
    /// The setting at <paramref name="settings"/><c>.openWorld</c>; null when absent or null. Every
    /// problem (starting with its field path) is added to <paramref name="problems"/> and gives null.
    /// </summary>
    /// <param name="settings">The Level's <c>settings</c> object (any kind when absent).</param>
    /// <param name="home">The Level's Chunk (the home Chunk).</param>
    /// <param name="hasRecipe">True when the Level names a valid Level Recipe.</param>
    /// <param name="problems">Receives every format problem.</param>
    /// <returns>The Open World setting, or null.</returns>
    public static OpenWorldSettings? Read(JsonElement settings, ChunkKey home, bool hasRecipe, List<string> problems)
    {
        ArgumentNullException.ThrowIfNull(problems);
        if (settings.ValueKind != JsonValueKind.Object || !settings.TryGetProperty("openWorld", out var value) || value.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        if (value.ValueKind != JsonValueKind.Object)
        {
            problems.Add("settings.openWorld: not an object or null");
            return null;
        }

        var before = problems.Count;
        foreach (var property in value.EnumerateObject())
        {
            if (property.Name is not ("rings" or "bounds" or "seaLevel"))
            {
                problems.Add($"settings.openWorld.{property.Name}: unknown key");
            }
        }

        var rings = ReadRings(value, problems);
        var bounds = ReadBounds(value, problems);
        double? seaLevel = null;
        if (value.TryGetProperty("seaLevel", out var sea) && sea.ValueKind != JsonValueKind.Null)
        {
            if (sea.ValueKind == JsonValueKind.Number && double.IsFinite(sea.GetDouble()))
            {
                seaLevel = sea.GetDouble();
            }
            else
            {
                problems.Add("settings.openWorld.seaLevel: not a finite number or null");
            }
        }

        if (!hasRecipe)
        {
            problems.Add("settings.recipe: an Open World needs a Level Recipe");
        }

        if (bounds is not null && !bounds.Contains(home))
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"chunk: the home Chunk ({home.X}, {home.Z}) lies outside settings.openWorld.bounds"));
        }

        return problems.Count > before ? null : new OpenWorldSettings(rings, bounds, seaLevel);
    }

    private static StreamingRings ReadRings(JsonElement openWorld, List<string> problems)
    {
        var defaults = StreamingRings.Default;
        if (!openWorld.TryGetProperty("rings", out var rings))
        {
            return defaults;
        }

        if (rings.ValueKind != JsonValueKind.Object)
        {
            problems.Add("settings.openWorld.rings: not an object");
            return defaults;
        }

        foreach (var property in rings.EnumerateObject())
        {
            if (property.Name is not ("simulate" or "render" or "lowDetail"))
            {
                problems.Add($"settings.openWorld.rings.{property.Name}: unknown key");
            }
        }

        var result = new StreamingRings(
            Radius(rings, "simulate", defaults.Simulate, problems),
            Radius(rings, "render", defaults.Render, problems),
            Radius(rings, "lowDetail", defaults.LowDetail, problems));
        if (result.Simulate > result.Render || result.Render > result.LowDetail)
        {
            problems.Add("settings.openWorld.rings: simulate <= render <= lowDetail does not hold");
        }

        return result;
    }

    private static int Radius(JsonElement rings, string name, int fallback, List<string> problems)
    {
        if (!rings.TryGetProperty(name, out var value))
        {
            return fallback;
        }

        if (value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var radius) && radius is >= 0 and <= StreamingRings.MaxRadius)
        {
            return radius;
        }

        problems.Add(string.Create(CultureInfo.InvariantCulture, $"settings.openWorld.rings.{name}: not an integer 0..{StreamingRings.MaxRadius}"));
        return fallback;
    }

    private static ChunkBounds? ReadBounds(JsonElement openWorld, List<string> problems)
    {
        if (!openWorld.TryGetProperty("bounds", out var bounds) || bounds.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        if (bounds.ValueKind != JsonValueKind.Object)
        {
            problems.Add("settings.openWorld.bounds: not an object or null");
            return null;
        }

        var before = problems.Count;
        foreach (var property in bounds.EnumerateObject())
        {
            if (property.Name is not ("minX" or "minZ" or "maxX" or "maxZ"))
            {
                problems.Add($"settings.openWorld.bounds.{property.Name}: unknown key");
            }
        }

        var minX = Coordinate(bounds, "minX", problems);
        var minZ = Coordinate(bounds, "minZ", problems);
        var maxX = Coordinate(bounds, "maxX", problems);
        var maxZ = Coordinate(bounds, "maxZ", problems);
        if (problems.Count > before)
        {
            return null;
        }

        if (minX > maxX || minZ > maxZ)
        {
            problems.Add("settings.openWorld.bounds: min exceeds max");
            return null;
        }

        return new ChunkBounds(minX, minZ, maxX, maxZ);
    }

    private static int Coordinate(JsonElement bounds, string name, List<string> problems)
    {
        if (bounds.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.Number && value.TryGetInt32(out var coordinate)
            && coordinate > -ChunkKey.Limit && coordinate < ChunkKey.Limit)
        {
            return coordinate;
        }

        problems.Add($"settings.openWorld.bounds.{name}: not an integer Chunk coordinate");
        return 0;
    }
}
