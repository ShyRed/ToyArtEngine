using System.Diagnostics.CodeAnalysis;
using System.Text.Json;
using System.Text.RegularExpressions;
using ToyArtEngine.Server.Content;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>A Level Recipe as the server runs it: its critical steps in Recipe order (M12 contract §5.2).</summary>
/// <param name="Name">The Recipe name (<c>&lt;kind&gt;.&lt;name&gt;</c>).</param>
/// <param name="CriticalSteps">The steps with <c>side: "critical"</c>, in Recipe order.</param>
/// <param name="CosmeticSteps">How many cosmetic steps the Recipe has (the client runs them).</param>
internal sealed record CriticalRecipe(string Name, IReadOnlyList<CriticalStep> CriticalSteps, int CosmeticSteps);

/// <summary>One critical step of a Recipe.</summary>
/// <param name="Id">The step id (camelCase, unique in the Recipe).</param>
/// <param name="Generator">The Critical Generator's name.</param>
/// <param name="GeneratorVersion">The Generator Version the step was written for.</param>
/// <param name="Params">The step's params object (detached).</param>
internal sealed record CriticalStep(string Id, string Generator, int GeneratorVersion, JsonElement Params);

/// <summary>Finds Level Recipes by name in the Project content (M12 contract §5.2).</summary>
internal interface ICriticalRecipeSource
{
    /// <summary>The Recipe named <paramref name="name"/>, when it exists and is valid.</summary>
    /// <param name="name">The Recipe name.</param>
    /// <param name="recipe">The Recipe when found and valid.</param>
    /// <returns>False when it is missing or invalid.</returns>
    bool TryGet(string name, [NotNullWhen(true)] out CriticalRecipe? recipe);

    /// <summary>The Recipe named <paramref name="name"/>.</summary>
    /// <param name="name">The Recipe name.</param>
    /// <returns>The Recipe.</returns>
    /// <exception cref="CriticalGenerationException">TAE8944 listing why it is missing or invalid.</exception>
    CriticalRecipe Get(string name);
}

/// <summary>
/// Reads the Project Recipe with Asset ID <c>recipe.</c> + name with every <c>.</c> replaced by
/// <c>-</c> through the Project content reader, checks <c>type</c>, <c>formatVersion</c> 1 and the
/// name, the wire limits of its critical steps (<see cref="CriticalLimits"/>: at most 16, step ids
/// of at most 32 characters), and caches the result (also a failure) per Asset ID and document revision. Thread-safe;
/// reads block the calling thread (a generation worker, never a Room thread).
/// </summary>
internal sealed partial class CriticalRecipeSource : ICriticalRecipeSource
{
    private readonly IContentSource _content;
    private readonly Lock _gate = new();
    private readonly Dictionary<string, (string Revision, CriticalRecipe? Recipe, IReadOnlyList<string> Problems)> _cache = new(StringComparer.Ordinal);

    /// <summary>The DI constructor.</summary>
    /// <param name="content">The Project content reader.</param>
    public CriticalRecipeSource(ProjectContentReader content)
        : this((IContentSource)content)
    {
    }

    /// <summary>A source over any content (tests).</summary>
    /// <param name="content">The content source.</param>
    public CriticalRecipeSource(IContentSource content)
    {
        ArgumentNullException.ThrowIfNull(content);
        _content = content;
    }

    /// <summary>The Asset ID of a Recipe name: <c>village.sample</c> → <c>recipe.village-sample</c>.</summary>
    /// <param name="name">The Recipe name.</param>
    /// <returns>The Asset ID.</returns>
    public static string AssetIdOf(string name)
    {
        ArgumentNullException.ThrowIfNull(name);
        return "recipe." + name.Replace('.', '-');
    }

    /// <inheritdoc/>
    public bool TryGet(string name, [NotNullWhen(true)] out CriticalRecipe? recipe)
    {
        recipe = Read(name).Recipe;
        return recipe is not null;
    }

    /// <inheritdoc/>
    public CriticalRecipe Get(string name)
    {
        var (recipe, problems) = Read(name);
        return recipe ?? throw CriticalGenerationException.From(ServerErrors.InvalidLevelRecipe(name, problems));
    }

    private (CriticalRecipe? Recipe, IReadOnlyList<string> Problems) Read(string name)
    {
        ArgumentNullException.ThrowIfNull(name);
        if (!RecipeName().IsMatch(name))
        {
            return (null, [$"\"{name}\" is not a Recipe name (<kind>.<name>, lower-case kebab segments)"]);
        }

        var assetId = AssetIdOf(name);
        if (!_content.TryRead(assetId, out var document))
        {
            return (null, [$"no Project Recipe {assetId} was found (only Project Recipes can be Level Recipes)"]);
        }

        lock (_gate)
        {
            if (_cache.TryGetValue(assetId, out var cached) && cached.Revision == document.Revision)
            {
                return (cached.Recipe, cached.Problems);
            }
        }

        var problems = new List<string>();
        var recipe = Parse(name, assetId, document.Text, problems);
        lock (_gate)
        {
            _cache[assetId] = (document.Revision, recipe, problems);
        }

        return (recipe, problems);
    }

    /// <summary>Parses a Recipe document; null with problems when it is not a valid Recipe named <paramref name="name"/>.</summary>
    internal static CriticalRecipe? Parse(string name, string assetId, string text, List<string> problems)
    {
        JsonDocument json;
        try
        {
            json = JsonDocument.Parse(text);
        }
        catch (JsonException exception)
        {
            problems.Add($"{assetId} is not JSON: {exception.Message}");
            return null;
        }

        using (json)
        {
            var root = json.RootElement;
            if (root.ValueKind != JsonValueKind.Object)
            {
                problems.Add($"{assetId} is not a JSON object");
                return null;
            }

            if (StringOf(root, "type") != "recipe")
            {
                problems.Add($"{assetId} has type \"{StringOf(root, "type")}\", not \"recipe\"");
            }

            if (!root.TryGetProperty("formatVersion", out var format) || format.ValueKind != JsonValueKind.Number
                || !format.TryGetInt32(out var version) || version != 1)
            {
                problems.Add($"{assetId} is not Recipe formatVersion 1");
            }

            if (StringOf(root, "name") != name)
            {
                problems.Add($"{assetId} is named \"{StringOf(root, "name")}\", not \"{name}\"");
            }

            var steps = ParseSteps(root, assetId, problems, out var cosmetic);
            return problems.Count == 0 ? new CriticalRecipe(name, steps, cosmetic) : null;
        }
    }

    private static List<CriticalStep> ParseSteps(JsonElement root, string assetId, List<string> problems, out int cosmetic)
    {
        cosmetic = 0;
        var steps = new List<CriticalStep>();
        if (!root.TryGetProperty("steps", out var list) || list.ValueKind != JsonValueKind.Array)
        {
            problems.Add($"{assetId} has no steps array");
            return steps;
        }

        var ids = new HashSet<string>(StringComparer.Ordinal);
        var index = 0;
        var critical = 0;
        foreach (var step in list.EnumerateArray())
        {
            var at = $"{assetId} steps[{index++}]";
            if (step.ValueKind != JsonValueKind.Object)
            {
                problems.Add($"{at} is not an object");
                continue;
            }

            var id = StringOf(step, "id");
            if (id is null || !ids.Add(id))
            {
                problems.Add(id is null ? $"{at} has no id" : $"{at} repeats the step id \"{id}\"");
                continue;
            }

            if (StringOf(step, "side") != "critical")
            {
                cosmetic++;
                continue;
            }

            if (++critical == CriticalLimits.MaxCriticalSteps + 1)
            {
                problems.Add($"{assetId} has more than {CriticalLimits.MaxCriticalSteps} critical steps (CriticalData holds {CriticalLimits.MaxCriticalSteps} outputs)");
            }

            if (id.Length > CriticalLimits.MaxStepIdLength)
            {
                problems.Add($"the critical step id \"{id}\" is longer than {CriticalLimits.MaxStepIdLength} characters");
                continue;
            }

            var generator = StringOf(step, "generator");
            var hasVersion = step.TryGetProperty("generatorVersion", out var versionValue)
                && versionValue.ValueKind == JsonValueKind.Number && versionValue.TryGetInt32(out _);
            var parameters = step.TryGetProperty("params", out var paramsValue) ? paramsValue : default;
            if (generator is null || !hasVersion || (parameters.ValueKind is not (JsonValueKind.Object or JsonValueKind.Undefined)))
            {
                problems.Add($"step \"{id}\" needs a generator name, an integer generatorVersion and a params object");
                continue;
            }

            var detached = parameters.ValueKind == JsonValueKind.Object ? parameters.Clone() : CanonicalJsonText.Parse("{}");
            steps.Add(new CriticalStep(id, generator, versionValue.GetInt32(), detached));
        }

        return steps;
    }

    private static string? StringOf(JsonElement element, string property) =>
        element.TryGetProperty(property, out var value) && value.ValueKind == JsonValueKind.String ? value.GetString() : null;

    [GeneratedRegex("^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+$")]
    private static partial Regex RecipeName();
}
