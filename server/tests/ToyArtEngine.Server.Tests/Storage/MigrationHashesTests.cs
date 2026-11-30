using ToyArtEngine.Server.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Storage;

/// <summary>§8.2: shipped migrations are never edited; MigrationHashes pins each file's SHA-256.</summary>
public sealed class MigrationHashesTests
{
    [Fact]
    public void EveryEmbeddedMigrationMatchesItsPinnedHash()
    {
        var migrations = MigrationRunner.LoadEmbedded();

        Assert.Equal(
            MigrationHashes.Expected.Keys.Order(StringComparer.Ordinal),
            migrations.Select(migration => migration.FileName).Order(StringComparer.Ordinal));
        foreach (var migration in migrations)
        {
            Assert.True(
                MigrationHashes.Expected[migration.FileName] == MigrationHashes.Compute(migration.Sql),
                $"{migration.FileName} changed after it shipped; add a new migration instead (hash {MigrationHashes.Compute(migration.Sql)}).");
        }
    }

    [Fact]
    public void TheHashIgnoresLineEndingStyle() =>
        Assert.Equal(MigrationHashes.Compute("a\nb\n"), MigrationHashes.Compute("a\r\nb\r\n"));
}
