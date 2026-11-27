namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// <c>ILogger</c> category names that mirror the TS logger categories one to one:
/// TS <c>"render"</c> is <c>"ToyArtEngine.Render"</c>, <c>"net"</c> is <c>"ToyArtEngine.Net"</c>, and so on
/// (<see cref="ForCategory"/> is the rule). <c>appsettings.json</c> log filters therefore read the same
/// as the client's <c>?log=</c> option.
/// </summary>
public static class ToyArtLogCategories
{
    /// <summary>The prefix every engine category starts with.</summary>
    public const string Prefix = "ToyArtEngine.";

    /// <summary>TS <c>"core"</c>: World, Entities, Components, scheduler.</summary>
    public const string Core = Prefix + "Core";

    /// <summary>TS <c>"events"</c>.</summary>
    public const string Events = Prefix + "Events";

    /// <summary>TS <c>"render"</c>.</summary>
    public const string Render = Prefix + "Render";

    /// <summary>TS <c>"input"</c>.</summary>
    public const string Input = Prefix + "Input";

    /// <summary>TS <c>"style"</c>.</summary>
    public const string Style = Prefix + "Style";

    /// <summary>TS <c>"animation"</c>.</summary>
    public const string Animation = Prefix + "Animation";

    /// <summary>TS <c>"engine"</c>.</summary>
    public const string Engine = Prefix + "Engine";

    /// <summary>TS <c>"game"</c>.</summary>
    public const string Game = Prefix + "Game";

    /// <summary>TS <c>"level"</c>.</summary>
    public const string Level = Prefix + "Level";

    /// <summary>TS <c>"net"</c>: networking and protocol.</summary>
    public const string Net = Prefix + "Net";

    /// <summary>TS <c>"generation"</c>: seeded critical generators.</summary>
    public const string Generation = Prefix + "Generation";

    /// <summary>Every engine category, keyed by its TS category name.</summary>
    public static IReadOnlyDictionary<string, string> All { get; } = new Dictionary<string, string>(StringComparer.Ordinal)
    {
        ["core"] = Core,
        ["events"] = Events,
        ["render"] = Render,
        ["input"] = Input,
        ["style"] = Style,
        ["animation"] = Animation,
        ["engine"] = Engine,
        ["game"] = Game,
        ["level"] = Level,
        ["net"] = Net,
        ["generation"] = Generation,
    };

    /// <summary>
    /// The <c>ILogger</c> category for a TS category: <see cref="Prefix"/> plus the name with its first
    /// letter in upper case (<c>"render"</c> → <c>"ToyArtEngine.Render"</c>). Plugin categories follow
    /// the same rule.
    /// </summary>
    /// <param name="tsCategory">A TS logger category, e.g. <c>"render"</c>.</param>
    /// <returns>The matching <c>ILogger</c> category name.</returns>
    public static string ForCategory(string tsCategory)
    {
        ArgumentException.ThrowIfNullOrEmpty(tsCategory);
        return Prefix + char.ToUpperInvariant(tsCategory[0]) + tsCategory[1..];
    }
}
