using System.Diagnostics.CodeAnalysis;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Content;
using ToyArtEngine.Server.Gameplay;
using ToyArtEngine.Server.Tests.Hosting;
using ToyArtEngine.Server.World;
using Xunit;

namespace ToyArtEngine.Server.Tests.Authority;

/// <summary>
/// M10 contract §5.2: the Level catalog reads spawn points and networked Entities (Level entries and
/// Prefab roots, merged field by field), caches per revision, reports unreadable documents once
/// (TAE8918), and treats keys it cannot read as code Levels; the Project content reader's sources.
/// </summary>
public sealed class LevelCatalogTests
{
    private const string Crate = """
        {"type":"prefab","formatVersion":1,"id":"prefab.crate","componentVersions":{},"entities":[
          {"id":"root","networked":{"simulation":"server","transferable":true},"transform":{"position":{"x":0,"y":0.5,"z":0},"rotation":{"x":0,"y":1,"z":0,"w":0}}},
          {"id":"lid","parent":{"entity":"root"}}
        ]}
        """;

    private const string RedCrate = """
        {"type":"prefab","formatVersion":1,"id":"prefab.crate-red","base":"prefab.crate","componentVersions":{},"entities":[
          {"id":"root","networked":{"persist":true}}
        ]}
        """;

    private const string Rug = """
        {"type":"prefab","formatVersion":1,"id":"prefab.rug","componentVersions":{},"entities":[
          {"id":"root"},{"id":"tassel","networked":{},"parent":{"entity":"root"}}
        ]}
        """;

    private const string Yard = """
        {"type":"level","formatVersion":3,"id":"level.yard","chunk":{"x":2,"z":-1},"componentVersions":{},
         "settings":{"spawnPoint":"start"},
         "entities":[
          {"id":"floor","transform":{"position":{"x":0,"y":0,"z":0}}},
          {"id":"start-1","spawnPoint":{"name":"start"},"transform":{"position":{"x":130,"y":1,"z":-60}}},
          {"id":"other","spawnPoint":{},"transform":{"position":{"x":1,"y":1,"z":1}}},
          {"id":"crate-1","$prefab":"prefab.crate","transform":{"position":{"x":131,"y":0,"z":-61}}},
          {"id":"crate-2","$prefab":"prefab.crate","networked":{"simulation":"delegated"}},
          {"id":"crate-3","$prefab":"prefab.crate-red","transform":{"position":{"x":132,"y":0,"z":-62}}},
          {"id":"bot","networked":{},"transform":{"position":{"x":133,"y":0,"z":-63}}},
          {"id":"rug","$prefab":"prefab.rug"},
          {"id":"ghost","$prefab":"prefab.missing"}
        ]}
        """;

    [Fact]
    public void ALevelGivesItsSpawnPointsAndNetworkedEntriesMergedWithPrefabRoots()
    {
        var content = new MemoryContent { ["level.yard"] = Yard, ["prefab.crate"] = Crate, ["prefab.crate-red"] = RedCrate, ["prefab.rug"] = Rug };
        var logs = new CapturingLoggerProvider();
        var catalog = new LevelCatalog(content, logs.CreateLogger("test"));

        var info = catalog.Get("level.yard");

        Assert.True(info.FromDocument);
        Assert.Equal(new ChunkKey(2, -1), info.Chunk);
        Assert.Equal("start", info.SpawnPointName);
        Assert.Equal([("start", 130.0), ("default", 1.0)], info.SpawnPoints.Select(point => (point.Name, point.Position.X)));
        var byId = info.NetworkedEntities.ToDictionary(entity => entity.StableId);
        Assert.Equal(["bot", "crate-1", "crate-2", "crate-3"], byId.Keys.Order());
        Assert.Equal(new NetworkedSettings(false, true, false), byId["crate-1"].Settings);
        Assert.Equal(new Vector3d(131, 0, -61), byId["crate-1"].Position); // The entry's transform wins.
        Assert.Equal(new QuaternionD(0, 1, 0, 0), byId["crate-1"].Rotation); // The root's rotation fills in.
        Assert.Equal(new NetworkedSettings(true, true, false), byId["crate-2"].Settings); // Field by field.
        Assert.Equal(new Vector3d(0, 0.5, 0), byId["crate-2"].Position); // No entry transform: the root's.
        Assert.Equal(new NetworkedSettings(false, true, true), byId["crate-3"].Settings); // Variant over its base.
        Assert.Equal(new NetworkedSettings(true, false, false), byId["bot"].Settings); // Component defaults.
        Assert.Equal("", byId["bot"].Prefab);
        Assert.Equal("prefab.crate", byId["crate-1"].Prefab);

        var warnings = logs.Lines.Where(line => line.Message.StartsWith("TAE8918", StringComparison.Ordinal)).ToList();
        Assert.Equal(2, warnings.Count); // The nested networked entry of prefab.rug and the missing Prefab.
        catalog.Get("level.yard");
        Assert.Equal(2, logs.Lines.Count(line => line.Message.StartsWith("TAE8918", StringComparison.Ordinal)));
        Assert.Equal(new NetworkedSettings(false, true, true), catalog.PrefabNetworking("prefab.crate-red"));
        Assert.Null(catalog.PrefabNetworking("prefab.rug"));
    }

    [Fact]
    public void NetworkedNullOnAnInstanceOrAVariantRemovesTheComponent()
    {
        const string PlainCrate = """
            {"type":"prefab","formatVersion":1,"id":"prefab.crate-plain","base":"prefab.crate","componentVersions":{},"entities":[
              {"id":"root","networked":null}
            ]}
            """;
        const string Level = """
            {"type":"level","formatVersion":3,"id":"level.opt-out","componentVersions":{},"entities":[
              {"id":"crate-1","$prefab":"prefab.crate"},
              {"id":"crate-2","$prefab":"prefab.crate","networked":null},
              {"id":"crate-3","$prefab":"prefab.crate-plain"},
              {"id":"bad","networked":5}
            ]}
            """;
        var content = new MemoryContent { ["level.opt-out"] = Level, ["prefab.crate"] = Crate, ["prefab.crate-plain"] = PlainCrate };
        var logs = new CapturingLoggerProvider();
        var catalog = new LevelCatalog(content, logs.CreateLogger("test"));

        Assert.False(catalog.Get("level.opt-out").FromDocument); // networked: 5 is malformed.

        content["level.opt-out"] = Level.Replace("\"networked\":5", "\"name\":\"fine\"", StringComparison.Ordinal);
        var info = catalog.Get("level.opt-out");

        Assert.True(info.FromDocument);
        Assert.Equal(["crate-1"], info.NetworkedEntities.Select(entity => entity.StableId));
        Assert.Null(catalog.PrefabNetworking("prefab.crate-plain"));
    }

    [Fact]
    public void TheCacheFollowsDocumentRevisions()
    {
        var content = new MemoryContent { ["level.yard"] = Yard, ["prefab.crate"] = Crate };
        var catalog = new LevelCatalog(content, new CapturingLoggerProvider().CreateLogger("test"));
        var first = catalog.Get("level.yard");
        Assert.Same(first, catalog.Get("level.yard"));

        content["prefab.crate"] = Crate.Replace("\"transferable\":true", "\"transferable\":false", StringComparison.Ordinal);
        var second = catalog.Get("level.yard");
        Assert.NotSame(first, second);
        Assert.False(second.NetworkedEntities.Single(entity => entity.StableId == "crate-1").Settings.Transferable);

        content["prefab.missing"] = Crate;
        Assert.Contains(catalog.Get("level.yard").NetworkedEntities, entity => entity.StableId == "ghost");
    }

    [Fact]
    public void UnreadableAndMissingLevelsAreCodeLevels()
    {
        var content = new MemoryContent { ["level.broken"] = "{\"type\":\"level\",\"entities\":[{\"id\":\"a\",\"networked\":{\"simulation\":\"remote\"}}]}", ["level.json"] = "{nope" };
        var logs = new CapturingLoggerProvider();
        var catalog = new LevelCatalog(content, logs.CreateLogger("test"));

        Assert.False(catalog.Get("level.broken").FromDocument);
        Assert.False(catalog.Get("level.json").FromDocument);
        Assert.False(catalog.Get("level.missing").FromDocument);
        Assert.False(catalog.Get("platformer").FromDocument);
        Assert.Equal("platformer", catalog.Get("platformer").Key);
        catalog.Get("level.broken");
        Assert.Equal(2, logs.Lines.Count(line => line.Message.StartsWith("TAE8918", StringComparison.Ordinal)));
    }

    [Fact]
    public void TheContentReaderTriesTheStoreThenTheClientManifestThenTheContentFolder()
    {
        var root = Directory.CreateTempSubdirectory("toyart-content-");
        try
        {
            var client = Directory.CreateDirectory(Path.Combine(root.FullName, "client", "content", "levels"));
            File.WriteAllText(Path.Combine(client.FullName, "a.level.json"), "{\"from\":\"client\"}");
            File.WriteAllText(Path.Combine(root.FullName, "client", "content", "assets.manifest.json"), """
                {"assets":{"level.a":{"file":"levels/a.level.json","hash":"sha256-1"},"level.evil":{"file":"../secret.json"}}}
                """);
            File.WriteAllText(Path.Combine(root.FullName, "client", "secret.json"), "{}");
            var folder = Directory.CreateDirectory(Path.Combine(root.FullName, "folder", "levels"));
            File.WriteAllText(Path.Combine(folder.FullName, "b.level.json"), "{\"from\":\"folder\"}");
            File.WriteAllText(Path.Combine(root.FullName, "folder", "assets.manifest.json"), """
                {"assets":{"level.a":{"file":"levels/b.level.json"},"level.b":{"file":"levels/b.level.json"}}}
                """);
            using var clientFiles = new PhysicalFileProvider(Path.Combine(root.FullName, "client"));
            var reader = new ProjectContentReader(null, clientFiles, Path.Combine(root.FullName, "folder"), new CapturingLoggerProvider().CreateLogger("test"));

            Assert.True(reader.TryRead("level.a", out ContentDocument? a));
            Assert.Equal(("{\"from\":\"client\"}", "file:sha256-1"), (a.Text, a.Revision));
            Assert.True(reader.TryRead("level.b", out string? b));
            Assert.Contains("folder", b, StringComparison.Ordinal);
            Assert.False(reader.TryRead("level.evil", out string? _));
            Assert.False(reader.TryRead("level.none", out string? _));
        }
        finally
        {
            root.Delete(recursive: true);
        }
    }

    /// <summary>Documents in memory; each write bumps the revision.</summary>
    private sealed class MemoryContent : IContentSource
    {
        private readonly Dictionary<string, ContentDocument> _documents = new(StringComparer.Ordinal);

        public string this[string assetId]
        {
            set => _documents[assetId] = new ContentDocument(value, "r" + (_documents.Count + 1) + value.Length);
        }

        public bool TryRead(string assetId, [NotNullWhen(true)] out ContentDocument? document) => _documents.TryGetValue(assetId, out document);
    }
}
