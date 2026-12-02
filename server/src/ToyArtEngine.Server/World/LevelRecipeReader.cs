using System.Globalization;
using System.Text.Json;
using System.Text.RegularExpressions;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Documents;

namespace ToyArtEngine.Server.World;

/// <summary>
/// Reads a Level Recipe setting (M12 contract §5.1, §5.2) from a Level document's
/// <c>settings.recipe</c> or from a live preview's <see cref="LevelRecipeSetting"/>, with the
/// format rules of TAE7312: a Recipe name, a uint32 seed, at most 256 overrides whose keys are
/// <c>&lt;stepId&gt;.&lt;param&gt;</c> and whose values are finite numbers, strings of at most 256
/// characters or booleans. Override values become canonical JSON text (what <c>formatDocument</c>
/// writes for them), so equal values give equal cache keys.
/// </summary>
internal static partial class LevelRecipeReader
{
    /// <summary>The most overrides one setting carries.</summary>
    public const int MaxOverrides = 256;

    /// <summary>The longest string override value, in characters.</summary>
    public const int MaxStringLength = 256;

    /// <summary>
    /// The setting at <paramref name="settings"/><c>.recipe</c>; null when absent or null. Problems
    /// are added to <paramref name="problems"/> and give null.
    /// </summary>
    /// <param name="settings">The Level's <c>settings</c> object.</param>
    /// <param name="problems">Receives every format problem.</param>
    /// <returns>The Level Recipe, or null.</returns>
    public static LevelRecipe? Read(JsonElement settings, List<string> problems)
    {
        ArgumentNullException.ThrowIfNull(problems);
        if (settings.ValueKind != JsonValueKind.Object || !settings.TryGetProperty("recipe", out var recipe) || recipe.ValueKind == JsonValueKind.Null)
        {
            return null;
        }

        if (recipe.ValueKind != JsonValueKind.Object)
        {
            problems.Add("settings.recipe is not an object");
            return null;
        }

        var before = problems.Count;
        var name = recipe.TryGetProperty("name", out var nameValue) && nameValue.ValueKind == JsonValueKind.String ? nameValue.GetString() ?? "" : "";
        CheckName(name, problems);
        uint seed = 0;
        if (!recipe.TryGetProperty("seed", out var seedValue) || seedValue.ValueKind != JsonValueKind.Number || !seedValue.TryGetUInt32(out seed))
        {
            problems.Add("settings.recipe.seed is not an integer 0..4294967295");
        }

        var overrides = new SortedDictionary<string, string>(StringComparer.Ordinal);
        if (recipe.TryGetProperty("overrides", out var overridesValue) && overridesValue.ValueKind != JsonValueKind.Null)
        {
            if (overridesValue.ValueKind != JsonValueKind.Object)
            {
                problems.Add("settings.recipe.overrides is not an object");
            }
            else if (overridesValue.EnumerateObject().Count() > MaxOverrides)
            {
                problems.Add(TooMany);
            }
            else
            {
                foreach (var entry in overridesValue.EnumerateObject())
                {
                    AddOverride(overrides, entry.Name, entry.Value, problems);
                }
            }
        }

        return problems.Count > before ? null : new LevelRecipe(name, seed, overrides);
    }

    /// <summary>A live preview's setting (<c>CriticalParams.recipe</c>); null with problems when it breaks a format rule.</summary>
    /// <param name="setting">The wire setting.</param>
    /// <param name="problems">Receives every format problem.</param>
    /// <returns>The Level Recipe, or null.</returns>
    public static LevelRecipe? FromSetting(LevelRecipeSetting setting, List<string> problems)
    {
        ArgumentNullException.ThrowIfNull(setting);
        ArgumentNullException.ThrowIfNull(problems);
        var before = problems.Count;
        CheckName(setting.Name, problems);
        var overrides = new SortedDictionary<string, string>(StringComparer.Ordinal);
        if (setting.Overrides.Length > MaxOverrides)
        {
            problems.Add(TooMany);
            return null;
        }

        foreach (var entry in setting.Overrides)
        {
            if (overrides.ContainsKey(entry.Key))
            {
                problems.Add($"the override \"{entry.Key}\" is given twice");
                continue;
            }

            try
            {
                using var json = JsonDocument.Parse(entry.Json);
                AddOverride(overrides, entry.Key, json.RootElement, problems);
            }
            catch (JsonException)
            {
                problems.Add($"the override \"{entry.Key}\" is not JSON");
            }
        }

        return problems.Count > before ? null : new LevelRecipe(setting.Name, setting.Seed, overrides);
    }

    /// <summary>
    /// The canonical JSON text of one override value: a finite number as JavaScript writes it, a
    /// quoted string of at most <see cref="MaxStringLength"/> characters, or <c>true</c>/<c>false</c>.
    /// </summary>
    /// <param name="value">The value.</param>
    /// <param name="text">The canonical text.</param>
    /// <returns>False for any other value.</returns>
    public static bool TryCanonicalValue(JsonElement value, out string text)
    {
        text = "";
        switch (value.ValueKind)
        {
            case JsonValueKind.True:
                text = "true";
                return true;
            case JsonValueKind.False:
                text = "false";
                return true;
            case JsonValueKind.Number when value.TryGetDouble(out var number) && double.IsFinite(number):
                text = JavaScriptNumberFormat.Format(number);
                return true;
            case JsonValueKind.String when value.GetString() is { Length: <= MaxStringLength } textValue:
                text = CanonicalJson.QuoteString(textValue);
                return true;
            default:
                return false;
        }
    }

    private static readonly string TooMany = string.Create(CultureInfo.InvariantCulture, $"more than {MaxOverrides} overrides");

    private static void CheckName(string name, List<string> problems)
    {
        if (!RecipeName().IsMatch(name))
        {
            problems.Add($"the Recipe name \"{name}\" is not <kind>.<name>");
        }
    }

    private static void AddOverride(SortedDictionary<string, string> overrides, string key, JsonElement value, List<string> problems)
    {
        if (!OverrideKey().IsMatch(key))
        {
            problems.Add($"the override key \"{key}\" is not <stepId>.<param>");
            return;
        }

        if (!TryCanonicalValue(value, out var text))
        {
            problems.Add(string.Create(CultureInfo.InvariantCulture, $"the override \"{key}\" is not a finite number, a string of at most {MaxStringLength} characters or a boolean"));
            return;
        }

        overrides[key] = text;
    }

    [GeneratedRegex("^[a-z][a-z0-9-]*(\\.[a-z][a-z0-9-]*)+$", RegexOptions.CultureInvariant)]
    private static partial Regex RecipeName();

    [GeneratedRegex("^[a-z][A-Za-z0-9]*\\.[a-z][A-Za-z0-9]*$", RegexOptions.CultureInvariant)]
    private static partial Regex OverrideKey();
}
