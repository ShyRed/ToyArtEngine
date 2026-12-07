using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Gameplay.Internal.Kit;
using ToyArtEngine.Server.Rooms;

namespace ToyArtEngine.Server.Gameplay.Internal;

/// <summary>
/// The built-in <c>ChooseDialogue</c> (M16 contract §13, §18.3): the <c>dialogue</c> document exists in
/// the Project content (TAE8969), the node and choice exist (TAE8970), the speaker (when not 0) is
/// within <c>Gameplay:DialogueRange</c> of the Character (TAE8967) and the choice's conditions hold on
/// the server's Flags (TAE8971); then its effects change the Flags and the answer is the next node
/// whose conditions hold ("" ends the conversation). TAE8971 also answers a node the Player cannot
/// be at: one not shown from the start or from the node the server answered last (following lines
/// and choices the client advances alone, skipping nodes whose conditions fail). A document is read
/// off the Room thread once and cached for the Room's life.
/// </summary>
internal static class DialogueAction
{
    /// <summary>Runs one <c>ChooseDialogue</c>.</summary>
    /// <param name="room">The Room.</param>
    /// <param name="context">The call.</param>
    /// <param name="request">The request.</param>
    /// <returns>The next node, or the first failed check's error.</returns>
    public static async ValueTask<GameActionOutcome<ChooseDialogueResult>> ChooseAsync(Room room, GameActionContext context, ChooseDialogueRequest request)
    {
        var content = room.KitContent;
        if (!content.TryGetCachedDialogue(request.Dialogue, out var dialogue))
        {
            var assetId = request.Dialogue;
            var loaded = await Task.Run(() => content.LoadDialogue(assetId), context.Aborted).ConfigureAwait(true);
            dialogue = content.CacheDialogue(assetId, loaded);
        }

        if (dialogue is null)
        {
            return KitActions.Refuse(room, context, "ChooseDialogue", EngineGameErrors.UnknownDialogue, "no usable dialogue document");
        }

        var choice = dialogue.Nodes.TryGetValue(request.Node, out var node)
            ? node.Choices.FirstOrDefault(candidate => candidate.Id == request.Choice)
            : null;
        if (choice is null)
        {
            return KitActions.Refuse(room, context, "ChooseDialogue", EngineGameErrors.UnknownDialogueChoice, "no such node or choice");
        }

        if (request.SpeakerNetId != 0 && !SpeakerInRange(room, context, request.SpeakerNetId))
        {
            return KitActions.Refuse(room, context, "ChooseDialogue", EngineGameErrors.TooFar, "the speaker is gone or beyond Gameplay:DialogueRange");
        }

        bool Holds(FlagRule rule) => ConditionHolds(FlagsOf(room, context, rule.Scope).Get(rule.Flag), rule);
        var session = room.GameplayOf(context.Player.PlayerId)?.DialogueNodes;
        var answered = session is not null && session.TryGetValue(dialogue.Id, out var last) ? last : null;
        if (!dialogue.OpenNodes(answered, Holds).Contains(request.Node))
        {
            return KitActions.Refuse(room, context, "ChooseDialogue", EngineGameErrors.DialogueConditionsFailed, $"node {request.Node} is not open to the Player");
        }

        if (!choice.Conditions.All(Holds))
        {
            return KitActions.Refuse(room, context, "ChooseDialogue", EngineGameErrors.DialogueConditionsFailed, "a condition does not hold");
        }

        try
        {
            foreach (var effect in choice.Effects)
            {
                Apply(FlagsOf(room, context, effect.Scope), effect);
            }
        }
        catch (ToyArtException exception) when (exception.Code == ToyArtErrorCodes.InvalidFlag)
        {
            return KitActions.Refuse(room, context, "ChooseDialogue", EngineGameErrors.Failed, exception.What);
        }

        var next = dialogue.Resolve(choice.Next, Holds);
        if (session is not null)
        {
            if (next.Length > 0)
            {
                session[dialogue.Id] = next;
            }
            else
            {
                session.Remove(dialogue.Id);
            }
        }

        return new ChooseDialogueResult { Next = next };
    }

    /// <summary>True when a condition holds for <paramref name="value"/> (ops <c>eq</c>, <c>ne</c>, <c>gte</c>, <c>lte</c>).</summary>
    /// <param name="value">The Flag's value.</param>
    /// <param name="rule">The condition.</param>
    /// <returns>Whether it holds.</returns>
    public static bool ConditionHolds(int value, FlagRule rule) => rule.Op switch
    {
        "eq" => value == rule.Value,
        "ne" => value != rule.Value,
        "gte" => value >= rule.Value,
        "lte" => value <= rule.Value,
        _ => false,
    };

    private static void Apply(IWorldFlags flags, FlagRule effect)
    {
        if (effect.Op == "add")
        {
            flags.Add(effect.Flag, effect.Value);
        }
        else
        {
            flags.Set(effect.Flag, effect.Value);
        }
    }

    private static IWorldFlags FlagsOf(Room room, GameActionContext context, FlagScope scope) =>
        scope == FlagScope.Player ? context.Player.Flags : room.WorldFlags;

    private static bool SpeakerInRange(Room room, GameActionContext context, uint speakerNetId) =>
        room.Entities.TryGetValue(speakerNetId, out var speaker)
        && KitActions.Within(context.Player.CharacterPosition, room.PositionOf(speaker), room.GameplaySettings.Kit.DialogueRangeM);
}
