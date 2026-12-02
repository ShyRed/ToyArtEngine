using System.Text.Json;
using ToyArtEngine.Protocol;
using ToyArtEngine.Server.Generation.Critical.Internal;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>
/// The generation service's §8.4 check of the built-in payloads: runs
/// <see cref="CriticalOutputValidator.Problems(object, LayoutData?)"/>, passing a placements
/// payload the layout its <c>layout</c> param names so proxies are checked against its walls.
/// </summary>
internal sealed class BuiltInOutputValidator : ICriticalOutputValidator
{
    /// <inheritdoc />
    public IReadOnlyList<string> Validate(CriticalGenerationContext context, CriticalPayload payload)
    {
        ArgumentNullException.ThrowIfNull(context);
        ArgumentNullException.ThrowIfNull(payload);
        return CriticalOutputValidator.Problems(payload.Data, LayoutOf(context, payload));
    }

    /// <summary>The layout a placements payload was made against, or null.</summary>
    private static LayoutData? LayoutOf(CriticalGenerationContext context, CriticalPayload payload)
    {
        if (payload.Data is not PlacementData)
        {
            return null;
        }

        JsonElement value;
        try
        {
            value = context.Params.Json("layout");
        }
        catch (KeyNotFoundException)
        {
            return null; // A Game Generator that emits placements without a layout param.
        }

        if (value.ValueKind != JsonValueKind.String)
        {
            return null; // A Game Generator whose own "layout" param is no step id (e.g. a preset index).
        }

        var stepId = value.GetString() ?? "";
        return stepId.Length > 0 && context.Earlier.TryGetValue(stepId, out var earlier) ? earlier.Data as LayoutData : null;
    }
}
