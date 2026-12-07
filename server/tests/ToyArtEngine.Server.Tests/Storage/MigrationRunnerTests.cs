using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Storage;

/// <summary>SRV-10/SRV-11 (§8.1, §8.2): migrations run once each, in their own transaction, and fail loudly (S6).</summary>
public sealed class MigrationRunnerTests
{
    [Fact]
    public void AFreshDatabaseGetsEveryTableAndOneRowPerMigration()
    {
        using var temp = new TempDatabase();
        var runner = temp.Runner();

        runner.Run();

        Assert.True(runner.Completed);
        var tables = temp.Column("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;");
        Assert.Equal(
            ["account_settings", "accounts", "assets", "audit_log", "chunk_generator_pins", "critical_data", "document_revisions", "edit_chunks", "edit_ops", "external_logins", "player_saves", "project_members", "refresh_tokens", "schema_migrations", "sessions", "sqlite_sequence", "world_entities", "world_flags", "world_generator_pins"],
            tables);
        Assert.Equal(["1:0001_init.sql", "2:0002_persistence.sql", "3:0003_critical_cache.sql", "4:0004_open_world.sql", "5:0005_chunk_pin_generator.sql", "6:0006_flags.sql", "7:0007_audit_log.sql"], temp.Column("SELECT version || ':' || name FROM schema_migrations;"));
    }

    [Fact]
    public void TheDatabaseIsInWalModeWithForeignKeys()
    {
        using var temp = new TempDatabase();
        temp.Runner().Run();

        Assert.Equal(["wal"], temp.Column("PRAGMA journal_mode;"));
        Assert.Equal(["1"], temp.Column("PRAGMA foreign_keys;"));
        Assert.Equal(["5000"], temp.Column("PRAGMA busy_timeout;"));
    }

    [Fact]
    public void RunningTwiceAppliesNothingNew()
    {
        using var temp = new TempDatabase();
        temp.Runner().Run();
        temp.Runner().Run();

        Assert.Equal(["1", "2", "3", "4", "5", "6", "7"], temp.Column("SELECT version FROM schema_migrations ORDER BY version;"));
    }

    [Fact]
    public void AFailingMigrationRollsBackAndThrowsTae8701()
    {
        using var temp = new TempDatabase();
        var migrations = new[]
        {
            MigrationRunner.Parse("0001_first.sql", "CREATE TABLE first (id TEXT);"),
            MigrationRunner.Parse("0002_broken.sql", "CREATE TABLE second (id TEXT); INSERT INTO missing VALUES (1);"),
        };

        var error = Assert.Throws<ToyArtException>(() => temp.Runner(migrations).Run());

        Assert.Equal(ToyArtErrorCodes.MigrationFailed, error.Code);
        Assert.Contains("0002_broken.sql", error.Message, StringComparison.Ordinal);
        Assert.Contains("missing", error.Message, StringComparison.Ordinal);
        var tables = temp.Column("SELECT name FROM sqlite_master WHERE type = 'table' ORDER BY name;");
        Assert.Equal(["first", "schema_migrations"], tables);
        Assert.Equal(["1"], temp.Column("SELECT version FROM schema_migrations;"));
    }

    [Fact]
    public void ADatabaseNewerThanTheServerThrowsTae8702()
    {
        using var temp = new TempDatabase();
        temp.Runner().Run();
        temp.Execute("INSERT INTO schema_migrations (version, name, applied_at) VALUES (9999, '9999_future.sql', '2030-01-01T00:00:00.0000000Z');");

        var error = Assert.Throws<ToyArtException>(() => temp.Runner().Run());

        Assert.Equal(ToyArtErrorCodes.DatabaseNewerThanServer, error.Code);
        Assert.Contains("9999", error.Message, StringComparison.Ordinal);
    }

    [Fact]
    public void APathThatCannotBeCreatedThrowsTae8703()
    {
        using var temp = new TempDatabase();
        Directory.CreateDirectory(temp.Folder);
        var blocker = Path.Combine(temp.Folder, "not-a-folder");
        File.WriteAllText(blocker, "a file where a folder should be");
        using var database = new SqliteDatabase(Path.Combine(blocker, "toyart.db"), Path.Combine(temp.Folder, "data"));

        var error = Assert.Throws<ToyArtException>(database.EnsureCreated);

        Assert.Equal(ToyArtErrorCodes.StorageUnavailable, error.Code);
    }

    [Theory]
    [InlineData("1_init.sql")]
    [InlineData("0001-init.sql")]
    [InlineData("0001_Init.sql")]
    [InlineData("0001_init.txt")]
    public void MigrationFileNamesFollowTheRule(string fileName) =>
        Assert.Throws<InvalidOperationException>(() => MigrationRunner.Parse(fileName, "SELECT 1;"));

    [Fact]
    public void EmbeddedMigrationsAreNumberedWithoutGaps()
    {
        var migrations = MigrationRunner.LoadEmbedded();

        Assert.NotEmpty(migrations);
        Assert.Equal(Enumerable.Range(1, migrations.Count), migrations.Select(migration => migration.Version));
    }
}
