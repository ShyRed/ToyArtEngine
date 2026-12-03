using System.Data.Common;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Deletes stale cache rows at start (M12 contract §6.2, M13 §14.1): for every registered Generator
/// name, the rows of a version that is not registered. Rows of every registered version stay, so a
/// pinned Open World keeps its cached Chunks. Rows of other Generators, unregistered ones included,
/// are never touched. The generation workers run it before their first request.
/// </summary>
/// <param name="generators">The registered Generators.</param>
/// <param name="repository">The cache table.</param>
/// <param name="logger">The <c>ToyArtEngine.Generation</c> logger.</param>
internal sealed class CriticalCacheJanitor(CriticalGeneratorRegistry generators, CriticalDataRepository repository, ILogger logger)
{
    /// <summary>Deletes the rows of unregistered versions of every registered Generator.</summary>
    /// <param name="cancellation">Cancels the deletes.</param>
    /// <returns>The rows deleted in total.</returns>
    public async Task<int> RunAsync(CancellationToken cancellation)
    {
        var total = 0;
        foreach (var generator in generators.LatestVersions)
        {
            try
            {
                foreach (var version in await repository.ListVersionsAsync(generator.Name, cancellation).ConfigureAwait(false))
                {
                    if (generators.IsRegistered(generator.Name, version))
                    {
                        continue;
                    }

                    var rows = await repository.DeleteVersionAsync(generator.Name, version, cancellation).ConfigureAwait(false);
                    if (rows > 0)
                    {
                        CriticalGenerationLog.StaleRowsDeleted(logger, rows, generator.Name, generator.Version);
                    }

                    total += rows;
                }
            }
            catch (DbException exception)
            {
                CriticalGenerationLog.CacheFailed(logger, "(janitor)", generator.Name, exception.Message);
            }
        }

        return total;
    }
}
