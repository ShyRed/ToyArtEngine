using System.Globalization;
using Microsoft.Extensions.Hosting;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The startup validation of a Game's registrations (M10 contract §8.2, TAE8925): tags, handlers and
/// data tables are checked once, and the tables are loaded, so a broken setup never reaches a Player.
/// </summary>
internal static class GameplayStartup
{
    /// <summary>The first tag a Game protocol may use (engine tags are 1–9999).</summary>
    public const int FirstGameTag = 10_000;

    /// <summary>Validates <paramref name="registry"/> and loads its tables into <paramref name="tables"/>.</summary>
    /// <param name="registry">The Game's registrations.</param>
    /// <param name="content">The content documents, or null when the server has no content.</param>
    /// <param name="tables">Receives the loaded tables.</param>
    /// <exception cref="ToyArtException">TAE8925 listing every problem.</exception>
    public static void Validate(GameplayRegistry registry, IContentDocuments? content, GameTables tables)
    {
        ArgumentNullException.ThrowIfNull(registry);
        ArgumentNullException.ThrowIfNull(tables);
        var problems = new List<string>();
        var defined = CheckProtocols(registry, problems);
        CheckHandlers(registry.Actions.Select(action => (action.Tag, action.Name, action.HandlerType.Name)), "gameAction", "Game Action", defined, problems);
        CheckHandlers(registry.EntityMessages.Select(message => (message.Tag, message.Name, "")), "entityMessage", "Entity message", defined, problems);
        tables.Load(registry, content, problems);
        if (problems.Count > 0)
        {
            throw ServerErrors.GameSetupInvalid(problems);
        }
    }

    /// <summary>Every tag of the registered protocols by tag (kind and name); reports Game tags below 10000 and shared tags.</summary>
    private static Dictionary<int, GameTagInfo> CheckProtocols(GameplayRegistry registry, List<string> problems)
    {
        var defined = new Dictionary<int, GameTagInfo>();
        foreach (var protocol in registry.Protocols)
        {
            foreach (var tag in protocol.Tags)
            {
                if (tag.Tag < FirstGameTag)
                {
                    problems.Add(Line($"- protocol {protocol.GetType().Name}: {tag.Kind} {tag.Name} has tag {tag.Tag}, below {FirstGameTag} (engine tags)"));
                    continue;
                }

                if (!defined.TryAdd(tag.Tag, tag))
                {
                    problems.Add(Line($"- tag {tag.Tag} is defined twice ({defined[tag.Tag].Name} and {tag.Name}): two registered protocols share it"));
                }
            }
        }

        return defined;
    }

    private static void CheckHandlers(
        IEnumerable<(int Tag, string Name, string HandlerName)> handlers, string kind, string label, Dictionary<int, GameTagInfo> defined, List<string> problems)
    {
        var seen = new HashSet<int>();
        foreach (var (tag, name, handlerName) in handlers)
        {
            var described = handlerName.Length > 0 ? $"{name} ({handlerName})" : name;
            if (!seen.Add(tag))
            {
                problems.Add(Line($"- {label} {described}: a second handler for tag {tag}"));
            }

            if (!defined.TryGetValue(tag, out var info) || info.Kind != kind)
            {
                problems.Add(Line($"- {label} {described}: no registered Game protocol defines a {kind} with tag {tag} (AddGameProtocol)"));
            }
        }
    }

    private static string Line(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}

/// <summary>
/// Runs <see cref="GameplayStartup.Validate"/> when the host starts: a TAE8925 failure stops the
/// host before it accepts a connection.
/// </summary>
/// <param name="registry">The Game's registrations.</param>
/// <param name="tables">The shared tables to load.</param>
/// <param name="content">The content documents.</param>
internal sealed class GameplayStartupCheck(GameplayRegistry registry, GameTables tables, IContentDocuments content) : IHostedService
{
    /// <inheritdoc/>
    public Task StartAsync(CancellationToken cancellationToken)
    {
        GameplayStartup.Validate(registry, content, tables);
        return Task.CompletedTask;
    }

    /// <inheritdoc/>
    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
