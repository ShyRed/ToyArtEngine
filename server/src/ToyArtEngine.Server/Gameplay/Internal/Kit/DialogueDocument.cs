using System.Text.Json;
using ToyArtEngine.Protocol;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>A condition or effect on one Flag (M16 contract §13.1).</summary>
/// <param name="Flag">The Flag name.</param>
/// <param name="Scope">The world or the choosing Player.</param>
/// <param name="Op">Conditions: eq, ne, gte, lte. Effects: set, add.</param>
/// <param name="Value">The operand.</param>
internal sealed record FlagRule(string Flag, FlagScope Scope, string Op, int Value);

/// <summary>One choice of a dialogue node.</summary>
/// <param name="Id">The choice id.</param>
/// <param name="Next">The next node, or null (end).</param>
/// <param name="Conditions">Every one must hold to choose it.</param>
/// <param name="Effects">Applied to the Flags when chosen, in order.</param>
internal sealed record DialogueChoice(string Id, string? Next, IReadOnlyList<FlagRule> Conditions, IReadOnlyList<FlagRule> Effects);

/// <summary>One dialogue node.</summary>
/// <param name="Id">The node id.</param>
/// <param name="Choices">Its choices (empty for a line).</param>
/// <param name="Next">A line's next node, or null (end).</param>
/// <param name="Conditions">A node whose conditions fail is skipped to its <paramref name="Next"/>.</param>
internal sealed record DialogueNode(string Id, IReadOnlyList<DialogueChoice> Choices, string? Next, IReadOnlyList<FlagRule> Conditions);

/// <summary>
/// The server's view of a <c>dialogue</c> Data Document (M16 contract §13.1, §18.3): its graph, the
/// conditions and the effects; String Table keys are the client's business and are not kept.
/// </summary>
/// <param name="Id">The Asset ID.</param>
/// <param name="Start">The id of the first node.</param>
/// <param name="Nodes">The nodes by id.</param>
internal sealed record DialogueDocument(string Id, string Start, IReadOnlyDictionary<string, DialogueNode> Nodes)
{
    /// <summary>The most nodes.</summary>
    public const int MaxNodes = 64;

    /// <summary>The most choices of one node.</summary>
    public const int MaxChoices = 6;

    /// <summary>The most conditions or effects of one node or choice.</summary>
    public const int MaxRules = 8;

    /// <summary>Parses and checks a document; throws <see cref="InvalidDataException"/> or <see cref="JsonException"/> naming the problem.</summary>
    /// <param name="assetId">The Asset ID it was read as.</param>
    /// <param name="json">The document text.</param>
    /// <returns>The document.</returns>
    public static DialogueDocument Parse(string assetId, string json)
    {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        KitJson.Require(root.ValueKind == JsonValueKind.Object && KitJson.String(root, "type") == "dialogue", "not a dialogue document");
        KitJson.Require(root.TryGetProperty("nodes", out var nodeList) && nodeList.ValueKind == JsonValueKind.Array, "no nodes array");
        KitJson.Require(nodeList.GetArrayLength() is > 0 and <= MaxNodes, $"nodes must hold 1 to {MaxNodes} nodes");
        var nodes = new Dictionary<string, DialogueNode>(StringComparer.Ordinal);
        foreach (var node in nodeList.EnumerateArray())
        {
            var id = KitJson.Id(node, "nodes[]");
            var choices = new List<DialogueChoice>();
            if (node.TryGetProperty("choices", out var choiceList) && choiceList.ValueKind == JsonValueKind.Array)
            {
                KitJson.Require(choiceList.GetArrayLength() is > 0 and <= MaxChoices, $"node {id}: choices must hold 1 to {MaxChoices} choices");
                foreach (var choice in choiceList.EnumerateArray())
                {
                    var choiceId = KitJson.Id(choice, $"node {id} choice");
                    KitJson.Require(choices.TrueForAll(other => other.Id != choiceId), $"node {id}: choice {choiceId} appears twice");
                    choices.Add(new DialogueChoice(choiceId, KitJson.OptionalString(choice, "next"), Rules(choice, "conditions", id), Rules(choice, "effects", id)));
                }
            }

            KitJson.Require(nodes.TryAdd(id, new DialogueNode(id, choices, KitJson.OptionalString(node, "next"), Rules(node, "conditions", id))), $"node {id} appears twice");
        }

        foreach (var node in nodes.Values)
        {
            foreach (var next in node.Choices.Select(choice => choice.Next).Append(node.Next))
            {
                KitJson.Require(next is null || nodes.ContainsKey(next), $"node {node.Id}: next node {next} does not exist");
            }
        }

        var start = KitJson.String(root, "start");
        KitJson.Require(start is not null && nodes.ContainsKey(start), $"start node {start} does not exist");
        return new DialogueDocument(assetId, start!, nodes);
    }

    /// <summary>
    /// The node a choice leads to after skipping nodes whose conditions fail (§13.1): the id, or ""
    /// for the end. A skipped node with choices ends the dialogue (it has no <c>next</c> to follow),
    /// as on the client.
    /// </summary>
    /// <param name="next">The choice's next node (null = end).</param>
    /// <param name="holds">Whether a condition holds.</param>
    /// <returns>The node id, or "".</returns>
    public string Resolve(string? next, Func<FlagRule, bool> holds)
    {
        ArgumentNullException.ThrowIfNull(holds);
        for (var steps = 0; next is not null && steps <= Nodes.Count; steps++)
        {
            var node = Nodes[next];
            if (node.Conditions.All(holds))
            {
                return node.Id;
            }

            next = node.Choices.Count == 0 ? node.Next : null;
        }

        return "";
    }

    /// <summary>
    /// The nodes a Player may choose in now (invariant 5): the node shown at <see cref="Start"/> and,
    /// when given, at <paramref name="answered"/> (the <c>next</c> the server answered last), plus
    /// every node the client reaches from them without the server: a line's <c>next</c> and the
    /// <c>next</c> of a choice with neither conditions nor effects (§13.2). Nodes whose conditions
    /// fail are skipped as in <see cref="Resolve"/>, so the conditions of every returned node hold.
    /// </summary>
    /// <param name="answered">The node the server answered last in this dialogue, or null.</param>
    /// <param name="holds">Whether a condition holds.</param>
    /// <returns>The node ids.</returns>
    public IReadOnlySet<string> OpenNodes(string? answered, Func<FlagRule, bool> holds)
    {
        ArgumentNullException.ThrowIfNull(holds);
        var open = new HashSet<string>(StringComparer.Ordinal);
        var pending = new Queue<string>();
        void Show(string? next)
        {
            var id = Resolve(next, holds);
            if (id.Length > 0 && open.Add(id))
            {
                pending.Enqueue(id);
            }
        }

        Show(Start);
        if (answered is not null && Nodes.ContainsKey(answered))
        {
            Show(answered);
        }

        while (pending.TryDequeue(out var id))
        {
            var node = Nodes[id];
            if (node.Choices.Count == 0)
            {
                Show(node.Next);
                continue;
            }

            foreach (var choice in node.Choices.Where(choice => choice.Conditions.Count == 0 && choice.Effects.Count == 0))
            {
                Show(choice.Next);
            }
        }

        return open;
    }

    private static List<FlagRule> Rules(JsonElement owner, string name, string node)
    {
        var rules = new List<FlagRule>();
        if (!owner.TryGetProperty(name, out var list) || list.ValueKind == JsonValueKind.Null)
        {
            return rules;
        }

        KitJson.Require(list.ValueKind == JsonValueKind.Array && list.GetArrayLength() <= MaxRules, $"node {node}: {name} must be a list of at most {MaxRules}");
        var ops = name == "effects" ? new[] { "set", "add" } : ["eq", "ne", "gte", "lte"];
        foreach (var rule in list.EnumerateArray())
        {
            KitJson.Require(rule.ValueKind == JsonValueKind.Object, $"node {node}: an entry of {name} is not an object");
            var flag = KitJson.String(rule, "flag") ?? "";
            KitJson.Require(FlagStore.IsValidName(flag), $"node {node}: \"{flag}\" is not a valid Flag name");
            var scope = KitJson.String(rule, "scope") ?? "world";
            KitJson.Require(scope is "world" or "player", $"node {node}: scope \"{scope}\" is not world or player");
            var op = KitJson.String(rule, "op") ?? "";
            KitJson.Require(ops.Contains(op), $"node {node}: op \"{op}\" is not one of {string.Join(", ", ops)}");
            rules.Add(new FlagRule(flag, scope == "player" ? FlagScope.Player : FlagScope.World, op, KitJson.Int32(rule, "value")));
        }

        return rules;
    }
}
