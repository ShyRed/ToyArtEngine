using System.Globalization;
using System.Text;
using System.Text.Json;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Resolves one critical step's params (M12 contract §5.3 steps 2–4): spec defaults ← step params
/// ← overrides whose key starts with <c>&lt;stepId&gt;.</c>; a <c>[min, max]</c> pair of an Integer
/// or Number param is sampled with <c>SeededRandom(SeedHierarchy.ParamSeed(stepSeed, name))</c>;
/// then every value is validated against its spec. All problems are collected, never only the first.
/// </summary>
internal static class CriticalParamResolver
{
    /// <summary>The longest String param, in characters.</summary>
    public const int MaxStringLength = 256;

    /// <summary>The largest Json param, in UTF-8 bytes of its canonical text.</summary>
    public const int MaxJsonBytes = 16 * 1024;

    /// <summary>Resolves the params of one step.</summary>
    /// <param name="generator">The step's Critical Generator.</param>
    /// <param name="stepId">The step id (override prefix and problem context).</param>
    /// <param name="stepSeed">The step seed (range sampling).</param>
    /// <param name="stepParams">The step's params object (or an undefined element for none).</param>
    /// <param name="overrides">Override key (<c>&lt;stepId&gt;.&lt;param&gt;</c>) → canonical JSON text; keys of other steps are ignored.</param>
    /// <param name="problems">Where problems are added.</param>
    /// <returns>The params, or null when a problem was found.</returns>
    public static CriticalParams? Resolve(
        ICriticalGenerator generator,
        string stepId,
        uint stepSeed,
        JsonElement stepParams,
        IReadOnlyDictionary<string, string> overrides,
        List<string> problems)
    {
        ArgumentNullException.ThrowIfNull(generator);
        ArgumentNullException.ThrowIfNull(overrides);
        ArgumentNullException.ThrowIfNull(problems);
        var before = problems.Count;
        var specs = generator.Params.ToDictionary(spec => spec.Name, StringComparer.Ordinal);
        var values = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var spec in generator.Params)
        {
            if (TryParse(spec.Default.Text, out var value))
            {
                values[spec.Name] = value;
            }
            else
            {
                problems.Add($"step \"{stepId}\": the default of {generator.Name}.{spec.Name} is not JSON");
            }
        }

        if (stepParams.ValueKind == JsonValueKind.Object)
        {
            foreach (var property in stepParams.EnumerateObject())
            {
                if (!specs.ContainsKey(property.Name))
                {
                    problems.Add($"step \"{stepId}\": {generator.Name} has no param \"{property.Name}\"{NameSuggestions.Hint(property.Name, specs.Keys)}");
                    continue;
                }

                values[property.Name] = property.Value.Clone();
            }
        }

        var prefix = stepId + ".";
        foreach (var (key, text) in overrides.Where(pair => pair.Key.StartsWith(prefix, StringComparison.Ordinal)).OrderBy(pair => pair.Key, StringComparer.Ordinal))
        {
            var name = key[prefix.Length..];
            if (!specs.ContainsKey(name))
            {
                problems.Add($"override \"{key}\": {generator.Name} has no param \"{name}\"{NameSuggestions.Hint(name, specs.Keys)}");
            }
            else if (TryParse(text, out var value))
            {
                values[name] = value;
            }
            else
            {
                problems.Add($"override \"{key}\": the value is not JSON");
            }
        }

        var resolved = new Dictionary<string, JsonElement>(StringComparer.Ordinal);
        foreach (var spec in generator.Params)
        {
            if (!values.TryGetValue(spec.Name, out var value))
            {
                continue;
            }

            var where = $"step \"{stepId}\" param \"{spec.Name}\"";
            if (spec.Kind is CriticalParamKind.Integer or CriticalParamKind.Number && value.ValueKind == JsonValueKind.Array)
            {
                if (Sample(spec, value, stepSeed, where, problems) is not { } sampled)
                {
                    continue;
                }

                value = sampled;
            }

            if (Validate(spec, value, where, problems) is { } valid)
            {
                resolved[spec.Name] = valid;
            }
        }

        if (problems.Count > before)
        {
            return null;
        }

        return new CriticalParams(resolved, CanonicalJsonText.OfObject(resolved));
    }

    /// <summary>Samples a <c>[min, max]</c> range (§5.3 step 3); null after adding a problem.</summary>
    private static JsonElement? Sample(CriticalParamSpec spec, JsonElement range, uint stepSeed, string where, List<string> problems)
    {
        var bounds = range.EnumerateArray().ToArray();
        if (bounds.Length != 2 || bounds.Any(bound => bound.ValueKind != JsonValueKind.Number || !bound.TryGetDouble(out _)))
        {
            problems.Add($"{where}: a range is a [min, max] pair of numbers");
            return null;
        }

        var low = bounds[0].GetDouble();
        var high = bounds[1].GetDouble();
        var integer = spec.Kind == CriticalParamKind.Integer;
        if (integer && (!IsInt32(low) || !IsInt32(high)))
        {
            problems.Add($"{where}: an Integer range needs two integers");
            return null;
        }

        if (low > high)
        {
            problems.Add(Format($"{where}: range min {low} is greater than max {high}"));
            return null;
        }

        if ((spec.Min is { } min && low < min) || (spec.Max is { } max && high > max))
        {
            problems.Add(Format($"{where}: range [{low}, {high}] leaves the bounds [{spec.Min?.ToString(CultureInfo.InvariantCulture) ?? "-∞"}, {spec.Max?.ToString(CultureInfo.InvariantCulture) ?? "∞"}]"));
            return null;
        }

        var random = new SeededRandom(SeedHierarchy.ParamSeed(stepSeed, spec.Name));
        if (integer)
        {
            return Number(random.Int((int)low, (int)high));
        }

        var value = random.Range(low, high);
        return Number(Math.Round(value * 1e6, MidpointRounding.ToEven) / 1e6);
    }

    /// <summary>Checks one value against its spec (§5.3 step 4); the (normalized) value, or null after adding a problem.</summary>
    private static JsonElement? Validate(CriticalParamSpec spec, JsonElement value, string where, List<string> problems)
    {
        switch (spec.Kind)
        {
            case CriticalParamKind.Integer:
                if (value.ValueKind != JsonValueKind.Number || !value.TryGetDouble(out var whole) || !IsInt32(whole))
                {
                    problems.Add($"{where}: must be an integer");
                    return null;
                }

                return InBounds(spec, whole, where, problems) ? Number(whole) : null;
            case CriticalParamKind.Number:
                if (value.ValueKind != JsonValueKind.Number || !value.TryGetDouble(out var number) || !double.IsFinite(number))
                {
                    problems.Add($"{where}: must be a finite number");
                    return null;
                }

                return InBounds(spec, number, where, problems) ? value : null;
            case CriticalParamKind.Boolean:
                if (value.ValueKind is not (JsonValueKind.True or JsonValueKind.False))
                {
                    problems.Add($"{where}: must be true or false");
                    return null;
                }

                return value;
            case CriticalParamKind.String or CriticalParamKind.Enum:
                return ValidateText(spec, value, where, problems);
            default:
                if (Encoding.UTF8.GetByteCount(CanonicalJsonText.Of(value)) > MaxJsonBytes)
                {
                    problems.Add($"{where}: JSON is larger than {MaxJsonBytes} bytes");
                    return null;
                }

                return value;
        }
    }

    private static JsonElement? ValidateText(CriticalParamSpec spec, JsonElement value, string where, List<string> problems)
    {
        if (value.ValueKind != JsonValueKind.String)
        {
            problems.Add($"{where}: must be a string");
            return null;
        }

        var text = value.GetString() ?? "";
        if (spec.Kind == CriticalParamKind.String && text.Length > MaxStringLength)
        {
            problems.Add($"{where}: longer than {MaxStringLength} characters");
            return null;
        }

        if (spec.Kind == CriticalParamKind.Enum && !(spec.Values ?? []).Contains(text, StringComparer.Ordinal))
        {
            problems.Add($"{where}: \"{text}\" is not one of {string.Join(", ", spec.Values ?? [])}{NameSuggestions.Hint(text, spec.Values ?? [])}");
            return null;
        }

        return value;
    }

    private static bool InBounds(CriticalParamSpec spec, double value, string where, List<string> problems)
    {
        if (spec.Min is { } min && value < min)
        {
            problems.Add(Format($"{where}: {value} is below the minimum {min}"));
            return false;
        }

        if (spec.Max is { } max && value > max)
        {
            problems.Add(Format($"{where}: {value} is above the maximum {max}"));
            return false;
        }

        return true;
    }

    private static bool IsInt32(double value) => value == Math.Floor(value) && value is >= int.MinValue and <= int.MaxValue;

    private static JsonElement Number(double value)
    {
        var buffer = new System.Buffers.ArrayBufferWriter<byte>();
        using (var writer = new Utf8JsonWriter(buffer, CanonicalJsonText.Compact))
        {
            CanonicalJsonText.WriteNumber(writer, value);
        }

        return CanonicalJsonText.Parse(Encoding.UTF8.GetString(buffer.WrittenSpan));
    }

    private static bool TryParse(string text, out JsonElement value)
    {
        try
        {
            value = CanonicalJsonText.Parse(text);
            return true;
        }
        catch (JsonException)
        {
            value = default;
            return false;
        }
    }

    private static string Format(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}
