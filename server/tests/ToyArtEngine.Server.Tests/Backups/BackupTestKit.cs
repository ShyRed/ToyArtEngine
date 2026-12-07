using System.Collections.Concurrent;
using System.Diagnostics.Metrics;
using System.Security.Cryptography;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.FileProviders;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging.Abstractions;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Assets;
using ToyArtEngine.Server.Audit;
using ToyArtEngine.Server.Backups;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Tests.Realtime;
using ToyArtEngine.Server.Tests.Storage;
using Xunit;

namespace ToyArtEngine.Server.Tests.Backups;

/// <summary>
/// A <see cref="BackupService"/> over a migrated temp database, its blob store and a backup folder in
/// the same temp folder, on a <see cref="ManualTimeProvider"/>, with a recording audit log.
/// </summary>
internal sealed class BackupFixture : IDisposable
{
    public BackupFixture(int keep = 7)
    {
        Temp.Runner().Run();
        Blobs = new BlobStore(Temp.Database);
        Store = new BackupStore(Path.Combine(Temp.Folder, "backups"));
        Options = new ToyArtOptions();
        Options.Backups.Keep = keep;
        var meters = new ServiceCollection().AddMetrics().BuildServiceProvider().GetRequiredService<IMeterFactory>();
        Service = new BackupService(
            Temp.Database, Blobs, Store, Microsoft.Extensions.Options.Options.Create(Options), Clock, new ToyArtMetrics(meters), Audit, NullLoggerFactory.Instance);
    }

    public TempDatabase Temp { get; } = new();

    public ManualTimeProvider Clock { get; } = new();

    public RecordingAuditRecorder Audit { get; } = new();

    public BlobStore Blobs { get; }

    public BackupStore Store { get; }

    public ToyArtOptions Options { get; }

    public BackupService Service { get; }

    /// <summary>Writes bytes into the blob store under their hash, with an Asset record that names it; returns the hash.</summary>
    public string AddBlob(byte[] bytes)
    {
        var sha256 = Convert.ToHexStringLower(SHA256.HashData(bytes));
        var path = Blobs.PathOf(sha256);
        Directory.CreateDirectory(Path.GetDirectoryName(path)!);
        File.WriteAllBytes(path, bytes);
        Temp.Execute(
            "INSERT INTO assets (project_id, asset_id, kind, media_type, file_name, sha256, size, created_at) "
            + $"VALUES ('test', 'texture.blob-{sha256[..12]}', 'texture', 'image/png', 'blob-{sha256[..12]}.png', '{sha256}', {bytes.Length}, '2026-12-07T00:00:00Z');");
        return sha256;
    }

    /// <summary>Deletes a blob and the Asset records that name it, as the Asset delete route does.</summary>
    public void RemoveBlob(string sha256)
    {
        Temp.Execute($"DELETE FROM assets WHERE sha256 = '{sha256}';");
        Blobs.Delete(sha256);
    }

    /// <summary>Takes an admin backup.</summary>
    public Task<BackupManifest> BackupAsync() => Service.CreateAsync(BackupTriggers.Admin, null, TestContext.Current.CancellationToken);

    /// <summary>A scheduler over the service (the environment is Production, so it is on unless the options say otherwise).</summary>
    public BackupScheduler Scheduler() =>
        new(Service, Clock, Microsoft.Extensions.Options.Options.Create(Options), new TestEnvironment("Production"), NullLoggerFactory.Instance);

    public void Dispose()
    {
        Service.Dispose();
        Temp.Dispose();
    }
}

/// <summary>Records every audit entry.</summary>
internal sealed class RecordingAuditRecorder : IAuditRecorder
{
    private readonly ConcurrentQueue<(string Action, string Target, string Details)> _entries = new();

    public IReadOnlyList<(string Action, string Target, string Details)> Entries => [.. _entries];

    public ValueTask RecordAsync(HttpContext? context, string action, string target, JsonObject? details, CancellationToken cancellationToken)
    {
        _entries.Enqueue((action, target, details?.ToJsonString() ?? "{}"));
        return ValueTask.CompletedTask;
    }
}

/// <summary>A host environment with a name and the current folder as content root.</summary>
internal sealed class TestEnvironment(string name) : IHostEnvironment
{
    public string EnvironmentName { get; set; } = name;

    public string ApplicationName { get; set; } = "tests";

    public string ContentRootPath { get; set; } = Directory.GetCurrentDirectory();

    public IFileProvider ContentRootFileProvider { get; set; } = new NullFileProvider();
}

/// <summary>Polling helpers for work that runs on a background thread.</summary>
internal static class Eventually
{
    /// <summary>Waits until <paramref name="condition"/> holds (at most 10 s).</summary>
    public static async Task TrueAsync(Func<bool> condition, string what)
    {
        var deadline = DateTime.UtcNow.AddSeconds(10);
        while (!condition())
        {
            if (DateTime.UtcNow > deadline)
            {
                throw new TimeoutException(what);
            }

            await Task.Delay(10, TestContext.Current.CancellationToken);
        }
    }
}
