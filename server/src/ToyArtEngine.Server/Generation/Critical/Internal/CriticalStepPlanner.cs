using System.Globalization;
using System.Security.Cryptography;
using System.Text;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>One critical step ready to run: its Generator, seed and resolved params.</summary>
/// <param name="Step">The Recipe step.</param>
/// <param name="Generator">The registered Generator of the step's version.</param>
/// <param name="Seed">The step seed (§5.4).</param>
/// <param name="Params">The resolved params.</param>
internal sealed record PlannedStep(CriticalStep Step, ICriticalGenerator Generator, uint Seed, CriticalParams Params);

/// <summary>
/// Turns a Level Recipe and a request into planned steps (M12 contract §5.3 step 1, §5.4): the
/// Generator must be registered with the step's version (or the request's pinned version, M13
/// §14.2), and every step's params must resolve. Every problem of every step goes into one TAE8944;
/// a pinned version that is not registered fails at once with TAE8955.
/// </summary>
internal static class CriticalStepPlanner
{
    /// <summary>Plans every critical step of <paramref name="recipe"/> for one Chunk.</summary>
    /// <param name="recipe">The Level Recipe.</param>
    /// <param name="request">The Chunk, world seed and overrides.</param>
    /// <param name="generators">The registered Generators.</param>
    /// <returns>The steps in Recipe order.</returns>
    /// <exception cref="CriticalGenerationException">TAE8944 with every problem; TAE8955 for a pinned version that is not registered.</exception>
    public static IReadOnlyList<PlannedStep> Plan(CriticalRecipe recipe, CriticalChunkRequest request, CriticalGeneratorRegistry generators)
    {
        ArgumentNullException.ThrowIfNull(recipe);
        ArgumentNullException.ThrowIfNull(request);
        ArgumentNullException.ThrowIfNull(generators);
        var problems = new List<string>();
        var planned = new List<PlannedStep>();
        var chunkSeed = SeedHierarchy.ChunkSeed(request.WorldSeed, request.Chunk.X, request.Chunk.Z);
        if (recipe.CriticalSteps.Count > CriticalLimits.MaxCriticalSteps)
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"the Recipe has {recipe.CriticalSteps.Count} critical steps; CriticalData holds {CriticalLimits.MaxCriticalSteps} outputs"));
        }

        foreach (var step in recipe.CriticalSteps)
        {
            if (step.Id.Length > CriticalLimits.MaxStepIdLength)
            {
                problems.Add($"the critical step id \"{step.Id}\" is longer than {CriticalLimits.MaxStepIdLength} characters");
                continue;
            }

            if (request.VersionPins is { } pins && pins.TryGetValue(step.Id, out var pinned))
            {
                // An Open World pin (M13 §14.2): that version or nothing, never a fallback.
                if (!generators.TryGet(step.Generator, pinned, out var pinnedGenerator))
                {
                    throw CriticalGenerationException.From(ServerErrors.PinnedGeneratorVersionMissing(step.Id, step.Generator, pinned));
                }

                PlanStep(step, pinnedGenerator, chunkSeed, request, problems, planned);
                continue;
            }

            if (!generators.TryGet(step.Generator, step.GeneratorVersion, out var generator))
            {
                problems.Add(generators.Latest(step.Generator) is { } other
                    ? string.Create(
                        CultureInfo.InvariantCulture,
                        $"step \"{step.Id}\": the Recipe was written for {step.Generator} version {step.GeneratorVersion}; the server has {other.Version}")
                    : $"step \"{step.Id}\": no Critical Generator \"{step.Generator}\" is registered{NameSuggestions.Hint(step.Generator, generators.LatestVersions.Select(known => known.Name))}");
                continue;
            }

            PlanStep(step, generator, chunkSeed, request, problems, planned);
        }

        if (problems.Count > 0)
        {
            throw CriticalGenerationException.From(ServerErrors.InvalidLevelRecipe(recipe.Name, problems));
        }

        return planned;
    }

    private static void PlanStep(CriticalStep step, ICriticalGenerator generator, uint chunkSeed, CriticalChunkRequest request, List<string> problems, List<PlannedStep> planned)
    {
        var seed = SeedHierarchy.StepSeed(chunkSeed, step.Id);
        if (CriticalParamResolver.Resolve(generator, step.Id, seed, step.Params, request.Overrides, problems) is { } parameters)
        {
            planned.Add(new PlannedStep(step, generator, seed, parameters));
        }
    }

    /// <summary>
    /// The input hash (§6.2): lower-case hex SHA-256 of the UTF-8 text
    /// <c>generator \n version \n seed \n params.Canonical \n</c> followed by
    /// <c>stepId=payloadHash \n</c> for every earlier output, sorted by step id.
    /// </summary>
    /// <param name="generator">The Generator name.</param>
    /// <param name="version">Its Generator Version.</param>
    /// <param name="seed">The step seed.</param>
    /// <param name="canonicalParams">The resolved params' canonical JSON.</param>
    /// <param name="earlier">The earlier outputs by step id.</param>
    /// <returns>The hash.</returns>
    public static string InputHash(string generator, int version, uint seed, string canonicalParams, IReadOnlyDictionary<string, CriticalPayload> earlier)
    {
        ArgumentNullException.ThrowIfNull(earlier);
        var text = new StringBuilder();
        text.Append(CultureInfo.InvariantCulture, $"{generator}\n{version}\n{seed}\n{canonicalParams}\n");
        foreach (var (stepId, payload) in earlier.OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            text.Append(CultureInfo.InvariantCulture, $"{stepId}={payload.Hash}\n");
        }

        return Convert.ToHexStringLower(SHA256.HashData(Encoding.UTF8.GetBytes(text.ToString())));
    }
}
