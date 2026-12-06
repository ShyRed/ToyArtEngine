using System.Globalization;
using System.Text.Json;
using ToyArtEngine.Server.Content;
using ToyArtEngine.Server.Gameplay;

namespace ToyArtEngine.Server.World;

/// <summary>The <c>networked</c> fields one document entry sets; null fields are left to the layer below (field-by-field merge, §5.2).</summary>
/// <param name="Present">True when the entry (or a layer below) has <c>networked</c>.</param>
/// <param name="Delegated">simulation is "delegated" (true) or "server" (false); null when unset.</param>
/// <param name="Transferable">transferable; null when unset.</param>
/// <param name="Persist">persist; null when unset.</param>
/// <param name="Removed">True when the entry sets <c>networked: null</c>, an instance patch that removes the Component: not networked, whatever the layers below say.</param>
internal readonly record struct NetworkedFields(bool Present, bool? Delegated, bool? Transferable, bool? Persist, bool Removed = false)
{
    /// <summary>These fields over <paramref name="under"/>: each set field wins, and a removal wins over everything below.</summary>
    public NetworkedFields Over(NetworkedFields under) =>
        Removed ? this : new(Present || under.Present, Delegated ?? under.Delegated, Transferable ?? under.Transferable, Persist ?? under.Persist);

    /// <summary>The final settings with the Component defaults (delegated, not transferable, not persisted).</summary>
    public NetworkedSettings ToSettings() => new(Delegated ?? true, Transferable ?? false, Persist ?? false);
}

/// <summary>What the server needs of one entry: <c>networked</c>, position and rotation (each may be unset).</summary>
/// <param name="Networked">The <c>networked</c> fields.</param>
/// <param name="Position">The <c>transform.position</c>, or null.</param>
/// <param name="Rotation">The <c>transform.rotation</c>, or null.</param>
/// <param name="Collectible">The <c>collectible</c> fields (M16 §18.3).</param>
internal readonly record struct EntryData(NetworkedFields Networked, Vector3d? Position, QuaternionD? Rotation, CollectibleFields Collectible = default)
{
    /// <summary>These values over <paramref name="under"/>.</summary>
    public EntryData Over(EntryData under) =>
        new(Networked.Over(under.Networked), Position ?? under.Position, Rotation ?? under.Rotation, Collectible.Over(under.Collectible));
}

/// <summary>
/// Parses Level and Prefab documents into <see cref="LevelInfo"/> (M10 contract §5.2; the Level
/// Recipe of <c>settings.recipe</c>, M12 §5.2, through <see cref="LevelRecipeReader"/>; the Open
/// World setting of <c>settings.openWorld</c>, M13 §4, through <see cref="OpenWorldSettingsReader"/>) with
/// <see cref="JsonDocument"/> (Native AOT safe). An Entity is networked when its Level entry or its
/// Prefab's root has <c>networked</c>; the entry's fields win field by field, and its transform wins
/// over the root's. Prefab Variants and a root that is itself an instance resolve to their base
/// root; <c>networked</c> on a non-root Prefab entry is refused (nested networked instances are
/// deferred) and reported as a problem.
/// </summary>
internal sealed class LevelDocumentParser(IContentSource content)
{
    /// <summary>The deepest chain of Prefab Variants and root instances followed.</summary>
    public const int MaxPrefabDepth = 8;

    /// <summary>Every document read (Asset ID → revision), for the catalog's cache key.</summary>
    public SortedDictionary<string, string> Revisions { get; } = new(StringComparer.Ordinal);

    /// <summary>Problems found (each becomes one TAE8918 warning per document revision).</summary>
    public List<(string AssetId, string Revision, string Problem)> Problems { get; } = [];

    private readonly Dictionary<string, EntryData?> _roots = new(StringComparer.Ordinal);

    /// <summary>Parses the Level document; throws <see cref="JsonException"/> or <see cref="InvalidDataException"/> when it is unreadable.</summary>
    /// <param name="key">The Level key.</param>
    /// <param name="document">The Level document.</param>
    /// <returns>The Level info.</returns>
    public LevelInfo ParseLevel(string key, ContentDocument document)
    {
        ArgumentNullException.ThrowIfNull(document);
        Revisions[key] = document.Revision;
        using var json = JsonDocument.Parse(document.Text);
        var root = json.RootElement;
        Require(root.ValueKind == JsonValueKind.Object && String(root, "type") == "level", "not a Level document");
        var chunk = root.TryGetProperty("chunk", out var chunkValue) && chunkValue.ValueKind == JsonValueKind.Object
            ? new ChunkKey((int)Number(chunkValue, "x", 0), (int)Number(chunkValue, "z", 0))
            : default;
        var spawnPointName = root.TryGetProperty("settings", out var settings) && settings.ValueKind == JsonValueKind.Object
            ? String(settings, "spawnPoint") ?? LevelInfo.DefaultSpawnPointName
            : LevelInfo.DefaultSpawnPointName;
        Require(root.TryGetProperty("entities", out var entities) && entities.ValueKind == JsonValueKind.Array, "no entities array");

        var spawnPoints = new List<SpawnPointInfo>();
        var networked = new List<NetworkedEntityInfo>();
        var kit = new LevelKitCollector(key);
        foreach (var entry in entities.EnumerateArray())
        {
            Require(entry.ValueKind == JsonValueKind.Object && String(entry, "id") is { Length: > 0 }, "an entry without an id");
            var id = String(entry, "id")!;
            var data = ReadEntry(entry);
            kit.AddSpawner(entry, id, data.Position ?? default, data.Rotation ?? QuaternionD.Identity);
            if (entry.TryGetProperty("spawnPoint", out var spawnPoint) && spawnPoint.ValueKind == JsonValueKind.Object)
            {
                var name = String(spawnPoint, "name") ?? LevelInfo.DefaultSpawnPointName;
                spawnPoints.Add(new SpawnPointInfo(name, data.Position ?? default, data.Rotation ?? QuaternionD.Identity));
            }

            var prefab = String(entry, "$prefab") ?? "";
            if (prefab.Length > 0 && PrefabRoot(prefab, 0) is { } prefabRoot)
            {
                data = data.Over(prefabRoot);
            }

            if (data.Networked.Present)
            {
                networked.Add(new NetworkedEntityInfo(id, prefab, data.Position ?? default, data.Rotation ?? QuaternionD.Identity, data.Networked.ToSettings()));
            }

            kit.AddCollectible(id, data.Collectible);
        }

        var prefabs = new Dictionary<string, NetworkedSettings?>(StringComparer.Ordinal);
        foreach (var (prefabId, prefabRoot) in _roots)
        {
            prefabs[prefabId] = prefabRoot is { Networked.Present: true } rootData ? rootData.Networked.ToSettings() : null;
            kit.AddPrefab(prefabId, prefabRoot?.Collectible ?? default);
        }

        var recipeProblems = new List<string>();
        var recipe = LevelRecipeReader.Read(settings, recipeProblems);
        foreach (var problem in recipeProblems)
        {
            Problems.Add((key, document.Revision, $"Level {key}: {problem}"));
        }

        var openWorldProblems = new List<string>();
        var openWorld = OpenWorldSettingsReader.Read(settings, chunk, recipe is not null, openWorldProblems);
        foreach (var problem in openWorldProblems)
        {
            Problems.Add((key, document.Revision, $"Level {key}: {problem}"));
        }

        return new LevelInfo(key, true, chunk, spawnPointName, spawnPoints, networked)
        {
            Prefabs = prefabs,
            Recipe = recipe,
            OpenWorld = openWorld,
            OpenWorldProblems = openWorldProblems,
            DocumentRevision = document.Revision,
            Spawners = kit.Spawners,
            SpawnerProblems = kit.SpawnerProblems,
            Collectibles = kit.Collectibles,
            PrefabCollectibles = kit.PrefabCollectibles,
        };
    }

    /// <summary>The merged root data of <paramref name="prefab"/>, or null when it cannot be read (a problem is recorded).</summary>
    /// <param name="prefab">The Prefab's Asset ID.</param>
    /// <param name="depth">How many Variant or instance links led here.</param>
    /// <returns>The root data.</returns>
    public EntryData? PrefabRoot(string prefab, int depth)
    {
        if (_roots.TryGetValue(prefab, out var cached))
        {
            return cached;
        }

        _roots[prefab] = null; // A cycle reads as unreadable.
        var result = ReadPrefabRoot(prefab, depth);
        _roots[prefab] = result;
        return result;
    }

    private EntryData? ReadPrefabRoot(string prefab, int depth)
    {
        if (!content.TryRead(prefab, out var document))
        {
            Revisions[prefab] = "";
            Problems.Add((prefab, "", $"the Prefab {prefab} was not found"));
            return null;
        }

        Revisions[prefab] = document.Revision;
        if (depth >= MaxPrefabDepth)
        {
            Problems.Add((prefab, document.Revision, $"Prefab {prefab}: more than {MaxPrefabDepth} Variant or root instance links"));
            return null;
        }

        try
        {
            using var json = JsonDocument.Parse(document.Text);
            var root = json.RootElement;
            Require(root.ValueKind == JsonValueKind.Object && String(root, "type") == "prefab", "not a Prefab document");
            Require(root.TryGetProperty("entities", out var entities) && entities.ValueKind == JsonValueKind.Array, "no entities array");
            var baseId = String(root, "base") ?? "";
            EntryData? rootData = null;
            var index = 0;
            foreach (var entry in entities.EnumerateArray())
            {
                Require(entry.ValueKind == JsonValueKind.Object, "an entry is not an object");
                var isRoot = baseId.Length > 0 ? String(entry, "id") == "root" && !entry.TryGetProperty("parent", out _) : index == 0;
                if (isRoot)
                {
                    rootData = ReadEntry(entry);
                    if (baseId.Length == 0 && String(entry, "$prefab") is { Length: > 0 } inner && PrefabRoot(inner, depth + 1) is { } innerRoot)
                    {
                        rootData = rootData.Value.Over(innerRoot);
                    }
                }
                else if (entry.TryGetProperty("networked", out var nested) && nested.ValueKind != JsonValueKind.Null)
                {
                    Problems.Add((prefab, document.Revision, $"Prefab {prefab}: entry \"{String(entry, "id")}\" has networked, but only a Prefab root can be networked in M10"));
                }

                index++;
            }

            var own = rootData ?? default;
            if (baseId.Length > 0)
            {
                return PrefabRoot(baseId, depth + 1) is { } baseRoot ? own.Over(baseRoot) : own;
            }

            Require(rootData is not null, "no root entry");
            return own;
        }
        catch (Exception exception) when (exception is JsonException or InvalidDataException or InvalidOperationException or FormatException)
        {
            Problems.Add((prefab, document.Revision, $"Prefab {prefab}: {exception.Message}"));
            return null;
        }
    }

    private static EntryData ReadEntry(JsonElement entry)
    {
        var fields = default(NetworkedFields);
        if (entry.TryGetProperty("networked", out var networked) && networked.ValueKind == JsonValueKind.Null)
        {
            fields = new NetworkedFields(false, null, null, null, Removed: true); // A ComponentPatchDocument removal.
        }
        else if (networked.ValueKind != JsonValueKind.Undefined)
        {
            Require(networked.ValueKind == JsonValueKind.Object, "networked is not an object or null");
            var simulation = String(networked, "simulation");
            Require(simulation is null or "delegated" or "server", $"networked.simulation \"{simulation}\" is not delegated or server");
            fields = new NetworkedFields(true, simulation is null ? null : simulation == "delegated", Bool(networked, "transferable"), Bool(networked, "persist"));
        }

        Vector3d? position = null;
        QuaternionD? rotation = null;
        if (entry.TryGetProperty("transform", out var transform) && transform.ValueKind == JsonValueKind.Object)
        {
            if (transform.TryGetProperty("position", out var p) && p.ValueKind == JsonValueKind.Object)
            {
                position = new Vector3d(Number(p, "x", 0), Number(p, "y", 0), Number(p, "z", 0));
            }

            if (transform.TryGetProperty("rotation", out var r) && r.ValueKind == JsonValueKind.Object)
            {
                rotation = new QuaternionD(Number(r, "x", 0), Number(r, "y", 0), Number(r, "z", 0), Number(r, "w", 1));
            }
        }

        return new EntryData(fields, position, rotation, LevelKitContent.ReadCollectible(entry));
    }

    private static string? String(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    private static bool? Bool(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.ValueKind is JsonValueKind.True or JsonValueKind.False ? value.GetBoolean() : null;

    private static double Number(JsonElement element, string name, double fallback)
    {
        if (!element.TryGetProperty(name, out var value))
        {
            return fallback;
        }

        Require(value.ValueKind == JsonValueKind.Number && double.IsFinite(value.GetDouble()), string.Create(CultureInfo.InvariantCulture, $"\"{name}\" is not a finite number"));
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
