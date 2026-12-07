using System.Globalization;
using System.Text.Json;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Gameplay.Internal.Kit;

namespace ToyArtEngine.Server.World;

/// <summary>What the server needs of a <c>collectible</c> (M16 contract §5, §18.3): the item it grants and its pickup rules.</summary>
/// <param name="Item">The item id.</param>
/// <param name="Count">How many (≥ 1).</param>
/// <param name="CollectRadiusM">The collect radius in metres.</param>
/// <param name="RespawnS">Seconds until it returns after a pickup (0 = never).</param>
internal sealed record CollectibleInfo(string Item, int Count, double CollectRadiusM, double RespawnS);

/// <summary>The <c>collectible</c> fields one document entry sets; null fields come from the layer below (the Prefab root).</summary>
/// <param name="Present">True when the entry (or a layer below) has <c>collectible</c>.</param>
/// <param name="Item">item; null when unset.</param>
/// <param name="Count">count; null when unset.</param>
/// <param name="CollectRadiusM">collectRadiusM; null when unset.</param>
/// <param name="RespawnS">respawnS; null when unset.</param>
internal readonly record struct CollectibleFields(bool Present, string? Item, int? Count, double? CollectRadiusM, double? RespawnS)
{
    /// <summary>The Component defaults (count 1, radius 0.6 m, no respawn).</summary>
    public const double DefaultCollectRadiusM = 0.6;

    /// <summary>These fields over <paramref name="under"/>: each set field wins.</summary>
    public CollectibleFields Over(CollectibleFields under) =>
        new(Present || under.Present, Item ?? under.Item, Count ?? under.Count, CollectRadiusM ?? under.CollectRadiusM, RespawnS ?? under.RespawnS);

    /// <summary>The final data, or null when not a collectible or its item is missing.</summary>
    public CollectibleInfo? ToInfo() =>
        Present && Item is { Length: > 0 } item ? new CollectibleInfo(item, Math.Max(1, Count ?? 1), Math.Max(0, CollectRadiusM ?? DefaultCollectRadiusM), Math.Max(0, RespawnS ?? 0)) : null;
}

/// <summary>One Level Spawner the server runs (M16 contract §11, §18.4).</summary>
/// <param name="StableId">The entry's Stable ID.</param>
/// <param name="Prefab">The Prefab it spawns.</param>
/// <param name="Position">The Spawner's position in metres.</param>
/// <param name="Rotation">The Spawner's rotation (spawned Entities get it).</param>
/// <param name="Schedule">The schedule fields.</param>
/// <param name="Enabled">The <c>enabled</c> field.</param>
/// <param name="Signal">The <c>signal</c> field ("" when none).</param>
internal sealed record SpawnerInfo(string StableId, string Prefab, Vector3d Position, QuaternionD Rotation, SpawnScheduleConfig Schedule, bool Enabled, string Signal);

/// <summary>
/// Reads the Gameplay Kit Components the server needs from Level and Prefab entries (M16 contract
/// §18.4): <c>collectible</c> (field by field over the Prefab root) and <c>spawner</c> (Level entries;
/// an unreadable one is a TAE8977 problem and skipped). Native AOT safe (<see cref="JsonDocument"/>).
/// </summary>
internal static class LevelKitContent
{
    /// <summary>The most Spawner points and waves.</summary>
    public const int MaxSpawnerEntries = 16;

    /// <summary>The <c>collectible</c> fields of an entry (default when it has none).</summary>
    /// <param name="entry">The entry.</param>
    /// <returns>The fields.</returns>
    public static CollectibleFields ReadCollectible(JsonElement entry)
    {
        if (!entry.TryGetProperty("collectible", out var collectible) || collectible.ValueKind != JsonValueKind.Object)
        {
            return default;
        }

        try
        {
            return new CollectibleFields(
                true,
                collectible.TryGetProperty("item", out var item) && item.ValueKind == JsonValueKind.String ? item.GetString() : null,
                Number(collectible, "count") is { } count ? (int)Math.Clamp(Math.Floor(count), 1, int.MaxValue) : null,
                Number(collectible, "collectRadiusM"),
                Number(collectible, "respawnS"));
        }
        catch (InvalidDataException)
        {
            return new CollectibleFields(true, "", null, null, null); // Unreadable: present, but no item (not collectible).
        }
    }

    /// <summary>The Spawner of a Level entry; null when it has none, or when it cannot be read (<paramref name="problem"/> says why).</summary>
    /// <param name="entry">The entry.</param>
    /// <param name="stableId">The entry's Stable ID.</param>
    /// <param name="position">The entry's position.</param>
    /// <param name="rotation">The entry's rotation.</param>
    /// <param name="problem">Why the Spawner cannot be read; null when it can (or there is none).</param>
    /// <returns>The Spawner.</returns>
    public static SpawnerInfo? ReadSpawner(JsonElement entry, string stableId, Vector3d position, QuaternionD rotation, out string? problem)
    {
        problem = null;
        if (!entry.TryGetProperty("spawner", out var spawner) || spawner.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        try
        {
            Require(spawner.ValueKind == JsonValueKind.Object, "spawner is not an object");
            var prefab = spawner.TryGetProperty("prefab", out var prefabValue) && prefabValue.ValueKind == JsonValueKind.String ? prefabValue.GetString() ?? "" : "";
            Require(prefab.Length > 0, "prefab is missing");
            var points = new List<Vector3d>();
            if (spawner.TryGetProperty("points", out var pointList) && pointList.ValueKind != JsonValueKind.Null)
            {
                Require(pointList.ValueKind == JsonValueKind.Array && pointList.GetArrayLength() <= MaxSpawnerEntries, $"points is not a list of at most {MaxSpawnerEntries}");
                points.AddRange(pointList.EnumerateArray().Select(point => Vector(point, default)));
            }

            var area = spawner.TryGetProperty("area", out var areaValue) ? Vector(areaValue, new Vector3d(2, 0, 2)) : new Vector3d(2, 0, 2);
            Require(area.X >= 0 && area.Y >= 0 && area.Z >= 0, "area has a negative half extent");
            Require(points.Count > 0 || area.X > 0 || area.Y > 0 || area.Z > 0, "no points and a zero area");
            var waves = new List<SpawnWave>();
            if (spawner.TryGetProperty("waves", out var waveList) && waveList.ValueKind != JsonValueKind.Null)
            {
                Require(waveList.ValueKind == JsonValueKind.Array && waveList.GetArrayLength() <= MaxSpawnerEntries, $"waves is not a list of at most {MaxSpawnerEntries}");
                foreach (var wave in waveList.EnumerateArray())
                {
                    Require(wave.ValueKind == JsonValueKind.Object, "a wave is not an object");
                    waves.Add(new SpawnWave((int)Integer(wave, "count", 1, 1, int.MaxValue), NonNegative(wave, "delayS", 0)));
                }
            }

            var schedule = new SpawnScheduleConfig(
                points,
                area,
                (int)Integer(spawner, "maxAlive", 3, 1, int.MaxValue),
                (int)Integer(spawner, "total", 0, 0, int.MaxValue),
                NonNegative(spawner, "respawnS", 5),
                NonNegative(spawner, "startDelayS", 0),
                waves,
                (uint)Integer(spawner, "seed", 0, 0, uint.MaxValue));
            var enabled = !spawner.TryGetProperty("enabled", out var enabledValue) || enabledValue.ValueKind != JsonValueKind.False;
            var signal = spawner.TryGetProperty("signal", out var signalValue) && signalValue.ValueKind == JsonValueKind.String ? signalValue.GetString() ?? "" : "";
            return new SpawnerInfo(stableId, prefab, position, rotation, schedule, enabled, signal);
        }
        catch (InvalidDataException exception)
        {
            problem = exception.Message;
            return null;
        }
    }

    private static Vector3d Vector(JsonElement value, Vector3d fallback)
    {
        if (value.ValueKind == JsonValueKind.Null)
        {
            return fallback;
        }

        Require(value.ValueKind == JsonValueKind.Object, "a vector is not an object");
        return new Vector3d(Number(value, "x") ?? fallback.X, Number(value, "y") ?? fallback.Y, Number(value, "z") ?? fallback.Z);
    }

    private static long Integer(JsonElement element, string name, long fallback, long min, long max)
    {
        var value = Number(element, name) ?? fallback;
        Require(value == Math.Floor(value) && value >= min && value <= max, string.Create(CultureInfo.InvariantCulture, $"{name} is not an integer from {min} to {max}"));
        return (long)value;
    }

    private static double NonNegative(JsonElement element, string name, double fallback)
    {
        var value = Number(element, name) ?? fallback;
        Require(value >= 0, $"{name} is negative");
        return value;
    }

    private static double? Number(JsonElement element, string name)
    {
        if (!element.TryGetProperty(name, out var value) || value.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        Require(value.ValueKind == JsonValueKind.Number && double.IsFinite(value.GetDouble()), $"{name} is not a finite number");
        return value.GetDouble();
    }

    private static void Require(bool condition, string problem)
    {
        if (!condition)
        {
            throw new InvalidDataException(problem);
        }
    }
}
