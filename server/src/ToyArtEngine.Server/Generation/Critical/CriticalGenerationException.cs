using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>
/// A critical generation failure with a TAE code: thrown by a Generator for bad input (TAE8945 by
/// convention; Generators may use their own code) and by the generation service (TAE8944–TAE8947).
/// </summary>
/// <param name="code">The error code.</param>
/// <param name="message">What happened.</param>
public sealed class CriticalGenerationException(string code, string message) : Exception(message)
{
    /// <summary>The error code, e.g. <c>"TAE8945"</c>.</summary>
    public string Code { get; } = code;

    /// <summary>Wraps an engine error: its code, and its full message (what, why, fix, docs).</summary>
    /// <param name="error">The engine error.</param>
    /// <returns>The exception.</returns>
    internal static CriticalGenerationException From(ToyArtException error) => new(error.Code, error.Message);
}
