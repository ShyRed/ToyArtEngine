namespace ToyArtEngine.Server.Health;

/// <summary>A condition /readyz waits for (database migrated; later: Generators registered, accepting Players).</summary>
public interface IReadinessCheck
{
    /// <summary>Short lower-case name shown in the /readyz answer, e.g. "database".</summary>
    string Name { get; }

    /// <summary>True when this condition holds.</summary>
    /// <param name="cancellationToken">Aborts the check.</param>
    /// <returns>Whether the server is ready as far as this check is concerned.</returns>
    ValueTask<bool> IsReadyAsync(CancellationToken cancellationToken);
}
