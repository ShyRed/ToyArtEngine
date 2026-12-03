using System.Globalization;
using System.Text;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// One shared run of a Chunk request in <see cref="CriticalGenerationService"/>: every caller with an
/// equal request (same <see cref="KeyOf"/>) waits for the same <see cref="Completion"/>.
/// </summary>
/// <param name="key">The sharing key.</param>
/// <param name="request">The first caller's request.</param>
/// <param name="cancel">Cancelled when no caller is left or the service stops.</param>
internal sealed class Flight(string key, CriticalChunkRequest request, CancellationTokenSource cancel)
{
    /// <summary>The sharing key.</summary>
    public string Key { get; } = key;

    /// <summary>The first caller's request.</summary>
    public CriticalChunkRequest Request { get; } = request;

    /// <summary>Cancelled when no caller is left or the service stops; disposed when the run ends.</summary>
    public CancellationTokenSource Cancel { get; } = cancel;

    /// <summary>The run's result for every caller.</summary>
    public TaskCompletionSource<CriticalChunkResult> Completion { get; } = new(TaskCreationOptions.RunContinuationsAsynchronously);

    /// <summary>Callers still waiting (guarded by the service's lock).</summary>
    public int Callers { get; set; }

    /// <summary>True once the run finished (guarded by the service's lock).</summary>
    public bool Done { get; set; }

    /// <summary>The in-flight sharing key: world, Chunk, Recipe, seed, the overrides and the version pins sorted by key.</summary>
    /// <param name="request">The request.</param>
    /// <returns>The key text.</returns>
    public static string KeyOf(CriticalChunkRequest request)
    {
        ArgumentNullException.ThrowIfNull(request);
        var key = new StringBuilder();
        key.Append(CultureInfo.InvariantCulture, $"{request.WorldId}\n{request.Chunk.X},{request.Chunk.Z}\n{request.Recipe}\n{request.WorldSeed}\n");
        foreach (var (name, value) in request.Overrides.OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            key.Append(name).Append('=').Append(value).Append('\n');
        }

        foreach (var (stepId, version) in (request.VersionPins ?? new Dictionary<string, int>()).OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            key.Append(CultureInfo.InvariantCulture, $"@{stepId}={version}\n");
        }

        return key.ToString();
    }
}
