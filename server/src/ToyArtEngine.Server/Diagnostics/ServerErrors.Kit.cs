using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// Gameplay Kit errors (M16 contract §18, §22) that are logged or thrown on the server rather than
/// answered to a Game Action (those are <see cref="Gameplay.EngineGameErrors"/>): invalid Flags,
/// unknown World Transformations and Level Spawners the server cannot read.
/// </summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8975: an invalid Flag name, or a scope that would hold more than 256 Flags.</summary>
    /// <param name="name">The Flag name.</param>
    /// <param name="problem">What is wrong.</param>
    /// <returns>The error.</returns>
    public static ToyArtException InvalidFlag(string name, string problem) => new(
        ToyArtErrorCodes.InvalidFlag,
        "Invalid Flag",
        $"The Flag \"{name}\" was refused: {problem}.",
        "Flag names are camelCase segments joined by dots (at most 64 characters), and a scope holds at most 256 Flags (ADR 0104).",
        "Rename the Flag, or keep fewer Flags per Game World and Player.");

    /// <summary>TAE8976: <c>Transformations.Start</c> with a document that does not exist.</summary>
    /// <param name="transformationId">The Asset ID.</param>
    /// <returns>The error.</returns>
    public static ToyArtException UnknownWorldTransformation(string transformationId) => new(
        ToyArtErrorCodes.UnknownWorldTransformation,
        "Unknown World Transformation",
        $"The World Transformation {transformationId} does not exist in the Project content.",
        "The server reads worldTransformation documents by Asset ID from the content (invariant 5).",
        "Check the Asset ID (transformation.<name>) and that deno task assets:import listed the document.");

    /// <summary>TAE8977: a Level <c>spawner</c> entry the server cannot read; the Spawner is skipped.</summary>
    /// <param name="level">The Level's Asset ID.</param>
    /// <param name="entity">The entry's Stable ID.</param>
    /// <param name="problem">What is wrong.</param>
    /// <returns>The error.</returns>
    public static ToyArtException InvalidSpawner(string level, string entity, string problem) => new(
        ToyArtErrorCodes.InvalidSpawner,
        "Invalid Spawner",
        string.Create(CultureInfo.InvariantCulture, $"The spawner of {entity} in {level} was skipped: {problem}."),
        "The server runs a Level's Spawners from its content and needs their prefab and limits.",
        "Fix the spawner Component in the Level (deno task assets:check).");
}
