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
/// <param name="Nodes">The nodes by id.</param>
internal sealed record DialogueDocument(string Id, IReadOnlyDictionary<string, DialogueNode> Nodes)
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

        return new DialogueDocument(assetId, nodes);
    }

    /// <summary>
    /// The node a choice leads to after skipping nodes whose conditions fail (§13.1): the id, or ""
    /// for the end.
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

            next = node.Next;
        }

        return "";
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
