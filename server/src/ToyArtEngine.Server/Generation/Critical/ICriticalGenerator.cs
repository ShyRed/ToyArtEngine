namespace ToyArtEngine.Server.Generation.Critical;

/// <summary>A deterministic server-side Generator whose output decides gameplay (ADR 0017, 0082).</summary>
public interface ICriticalGenerator
{
    /// <summary>camelCase name; the Recipe step's <c>generator</c>. Unique per server (TAE8942).</summary>
    string Name { get; }

    /// <summary>Generator Version ≥ 1; bump it whenever output for the same inputs changes.</summary>
    int Version { get; }

    /// <summary>One sentence for the catalog and the editor.</summary>
    string Doc { get; }

    /// <summary>The Critical Data payload tag this Generator returns.</summary>
    int DataTag { get; }

    /// <summary>Parameter schema, in display order.</summary>
    IReadOnlyList<CriticalParamSpec> Params { get; }

    /// <summary>
    /// Produces the output for one Chunk. MUST be pure: no I/O, no clock, no shared mutable state,
    /// only the APIs allowed by ADR 0082. Throw <see cref="CriticalGenerationException"/> for bad
    /// input; any other exception is reported as TAE8946.
    /// </summary>
    /// <param name="context">The Chunk, seeds, resolved params and earlier outputs.</param>
    /// <returns>The encoded output (<see cref="CriticalPayload.From{T}(T)"/>).</returns>
    CriticalPayload Generate(CriticalGenerationContext context);
}
