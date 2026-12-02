using System.Data.Common;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Deletes stale cache rows at start (M12 contract §6.2, exit criterion 3): for every registered
/// Generator, the rows of its name with another Generator Version. Rows of other Generators,
/// unregistered ones included, are never touched. The generation workers run it before their first
/// request.
/// </summary>
/// <param name="generators">The registered Generators.</param>
/// <param name="repository">The cache table.</param>
/// <param name="logger">The <c>ToyArtEngine.Generation</c> logger.</param>
internal sealed class CriticalCacheJanitor(CriticalGeneratorRegistry generators, CriticalDataRepository repository, ILogger logger)
{
    /// <summary>Deletes the stale rows of every registered Generator.</summary>
    /// <param name="cancellation">Cancels the deletes.</param>
    /// <returns>The rows deleted in total.</returns>
    public async Task<int> RunAsync(CancellationToken cancellation)
    {
        var total = 0;
        foreach (var generator in generators.All)
        {
            try
            {
                var rows = await repository.DeleteStaleVersionsAsync(generator.Name, generator.Version, cancellation).ConfigureAwait(false);
                if (rows > 0)
                {
                    CriticalGenerationLog.StaleRowsDeleted(logger, rows, generator.Name, generator.Version);
                }

                total += rows;
            }
            catch (DbException exception)
            {
                CriticalGenerationLog.CacheFailed(logger, "(janitor)", generator.Name, exception.Message);
            }
        }

        return total;
    }
}
