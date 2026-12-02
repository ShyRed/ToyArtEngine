namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>
/// Golden hashes of Critical Generator outputs (M12 contract §9.1, QA-05): SHA-256 of the payload
/// per Generator, version, world seed, Chunk, step and params. Public so Games can check their own
/// Generators in their tests.
/// </summary>
public sealed class CriticalGoldenSet
{
    private CriticalGoldenSet()
    {
    }

    /// <summary>Reads a golden file (<c>{ "description", "entries": [...] }</c>).</summary>
    /// <param name="path">The file path.</param>
    /// <returns>The set.</returns>
    public static CriticalGoldenSet Load(string path) =>
        throw new NotImplementedException("Stream A implements CriticalGoldenSet.Load (M12 §9.1).");

    /// <summary>
    /// Regenerates every entry with the given Generators and lists the problems: a hash mismatch,
    /// a registered version without entries, entries of a version that is not registered.
    /// </summary>
    /// <param name="generators">The registered Generators.</param>
    /// <returns>Every problem; empty when the outputs match.</returns>
    public IReadOnlyList<string> Verify(IEnumerable<ICriticalGenerator> generators) =>
        throw new NotImplementedException("Stream A implements CriticalGoldenSet.Verify (M12 §9.1).");

    /// <summary>
    /// Update mode (<c>TOYART_UPDATE_GOLDEN=1</c>): adds entries for versions without entries, removes
    /// entries of unregistered versions and writes the file; refuses to change an existing entry's hash.
    /// </summary>
    /// <param name="generators">The registered Generators.</param>
    /// <param name="path">The file to write.</param>
    /// <returns>The refusals (changed hashes of existing entries); empty when the file was written.</returns>
    public IReadOnlyList<string> Update(IEnumerable<ICriticalGenerator> generators, string path) =>
        throw new NotImplementedException("Stream A implements CriticalGoldenSet.Update (M12 §9.1).");
}
