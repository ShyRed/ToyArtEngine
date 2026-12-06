using System.Text.Json;

namespace ToyArtEngine.Server.Gameplay.Internal.Kit;

/// <summary>
/// The server's view of a <c>worldTransformation</c> Data Document (M16 contract §15.1, §18.4): the
/// world Flag that records it and its length. Stage effects are applied by clients.
/// </summary>
/// <param name="Id">The Asset ID.</param>
/// <param name="Flag">The world Flag set when it starts.</param>
/// <param name="LengthMs">The last stage's <c>atS</c> plus its <c>style.durationS</c>, in ms.</param>
internal sealed record TransformationDocument(string Id, string Flag, long LengthMs)
{
    /// <summary>The most stages.</summary>
    public const int MaxStages = 16;

    /// <summary>Parses and checks a document; throws <see cref="InvalidDataException"/> or <see cref="JsonException"/> naming the problem.</summary>
    /// <param name="assetId">The Asset ID it was read as.</param>
    /// <param name="json">The document text.</param>
    /// <returns>The document.</returns>
    public static TransformationDocument Parse(string assetId, string json)
    {
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        KitJson.Require(root.ValueKind == JsonValueKind.Object && KitJson.String(root, "type") == "worldTransformation", "not a worldTransformation document");
        var flag = KitJson.String(root, "flag") ?? "";
        KitJson.Require(FlagStore.IsValidName(flag), $"\"{flag}\" is not a valid Flag name");
        KitJson.Require(root.TryGetProperty("stages", out var stages) && stages.ValueKind == JsonValueKind.Array, "no stages array");
        KitJson.Require(stages.GetArrayLength() is > 0 and <= MaxStages, $"stages must hold 1 to {MaxStages} stages");
        var lastAt = 0.0;
        var length = 0.0;
        foreach (var stage in stages.EnumerateArray())
        {
            KitJson.Id(stage, "a stage");
            var at = KitJson.Number(stage, "atS", 0);
            KitJson.Require(at >= lastAt, "stage atS values must not decrease");
            lastAt = at;
            var duration = stage.TryGetProperty("style", out var style) && style.ValueKind == JsonValueKind.Object ? KitJson.Number(style, "durationS", 0) : 0;
            KitJson.Require(duration >= 0, "a style durationS is negative");
            length = at + duration;
        }

        return new TransformationDocument(assetId, flag, (long)Math.Ceiling(length * 1000));
    }
}
