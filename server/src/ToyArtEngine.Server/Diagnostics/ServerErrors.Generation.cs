using System.Globalization;

namespace ToyArtEngine.Server.Diagnostics;

/// <summary>
/// Critical generation errors (M12 contract §16): Generator registration, payload types, Level
/// Recipes, validation, failures, timeouts and live previews. They travel in the server log, as
/// the <c>code</c> of <c>CriticalUnavailable</c> and <c>CriticalParamsResult</c>, and as the
/// <c>Code</c> of a <c>CriticalGenerationException</c>.
/// </summary>
internal static partial class ServerErrors
{
    /// <summary>TAE8942: two Critical Generators with one name.</summary>
    public static ToyArtException DuplicateCriticalGenerator(string name, string first, string second) => new(
        ToyArtErrorCodes.DuplicateCriticalGenerator,
        "Duplicate Critical Generator",
        $"The Critical Generator name \"{name}\" is registered by both {first} and {second}.",
        "A Recipe step names its Critical Generator by name, so every name is unique per server.",
        "Rename one Generator (its Name property), or register it once.");

    /// <summary>TAE8942: a Critical Generator name that is not camelCase or longer than the wire allows.</summary>
    public static ToyArtException InvalidCriticalGeneratorName(string name, string generator, int maxLength) => new(
        ToyArtErrorCodes.DuplicateCriticalGenerator,
        "Invalid Critical Generator name",
        $"The Critical Generator name \"{name}\" of {generator} is not a camelCase name of at most {maxLength} characters.",
        "A Recipe step names its Critical Generator by name, and CriticalData carries the name in 64 characters.",
        "Rename the Generator (its Name property) to a camelCase name such as \"boulderField\".");

    /// <summary>TAE8943: no formatter for a Critical Data type or tag.</summary>
    public static ToyArtException CriticalDataTypeNotRegistered(string what) => new(
        ToyArtErrorCodes.CriticalDataTypeNotRegistered,
        "Critical Data type not registered",
        $"No Critical Data formatter is registered for {what}.",
        "Critical payloads are encoded with the codec engine or Game codegen generated for their criticalData() definition.",
        "Declare the payload with criticalData() in protocol/schema.ts, run the codegen, and register the Game protocol (AddGameProtocol).");

    /// <summary>TAE8944: a Level Recipe the server cannot run; lists every problem.</summary>
    public static ToyArtException InvalidLevelRecipe(string recipe, IEnumerable<string> problems) => new(
        ToyArtErrorCodes.InvalidLevelRecipe,
        "Invalid Level Recipe",
        $"The Level Recipe \"{recipe}\" cannot run: {string.Join("; ", problems)}.",
        "The server runs a Level Recipe's critical steps with registered Critical Generators of the Recipe's Generator Versions and validated params.",
        "Fix every listed problem in the Recipe or the Level's settings.recipe overrides, or register the missing Generator.");

    /// <summary>TAE8945: a payload failed validation or the size limit.</summary>
    public static ToyArtException InvalidCriticalData(string step, string generator, string reason) => new(
        ToyArtErrorCodes.InvalidCriticalData,
        "Invalid Critical Data",
        $"The output of step \"{step}\" ({generator}) is invalid: {reason}.",
        "Critical Data is validated before it is cached or sent, so clients never receive broken gameplay data.",
        "Fix the Generator (a bug in its output), or raise ToyArt:Generation:MaxPayloadBytes for a larger valid payload.");

    /// <summary>TAE8946: a Critical Generator threw.</summary>
    public static ToyArtException CriticalGeneratorFailed(string step, string generator, int version, string reason) => new(
        ToyArtErrorCodes.CriticalGeneratorFailed,
        "Critical Generator failed",
        string.Create(CultureInfo.InvariantCulture, $"Step \"{step}\" ({generator}@{version}) threw: {reason}."),
        "A Critical Generator's exception fails the whole Chunk request; no partial Critical Data is sent.",
        "Fix the Generator; the server log has the exception with the step, seed and Chunk.");

    /// <summary>TAE8947: a step exceeded Generation:StepTimeout.</summary>
    public static ToyArtException CriticalGenerationTimeout(string step, string generator, TimeSpan timeout) => new(
        ToyArtErrorCodes.CriticalGenerationTimeout,
        "Critical generation timed out",
        string.Create(CultureInfo.InvariantCulture, $"Step \"{step}\" ({generator}) did not finish within {timeout.TotalSeconds} s."),
        "Each critical step runs with ToyArt:Generation:StepTimeout so a stuck Generator cannot hold a Room's Level.",
        "Make the Generator faster or its params smaller, or raise ToyArt:Generation:StepTimeout.");

    /// <summary>TAE8947: a Generator has too many runs that timed out and still run; new runs are refused.</summary>
    public static ToyArtException CriticalGeneratorStuck(string step, string generator, int runs) => new(
        ToyArtErrorCodes.CriticalGenerationTimeout,
        "Critical Generator stuck",
        string.Create(CultureInfo.InvariantCulture, $"Step \"{step}\" ({generator}) was not started: {runs} earlier runs of {generator} timed out and are still running."),
        "A run that ignores its cancellation token keeps a thread busy after its timeout, so the server refuses more runs of that Generator until they end.",
        "Make the Generator observe context.Cancellation and finish within ToyArt:Generation:StepTimeout; the server log names the stuck step.");

    /// <summary>TAE8948: CriticalParams without Project editor rights.</summary>
    public static ToyArtException CriticalPreviewForbidden() => new(
        ToyArtErrorCodes.CriticalPreviewForbidden,
        "Not allowed to preview",
        "The Account of this connection may not preview Level Recipe settings.",
        "A live preview changes the Room's gameplay data for everyone, so it needs the rights to edit the Project's documents.",
        "Sign in with an Account that is an admin, an editor or a Project member with the editor role.");

    /// <summary>TAE8949: CriticalParams for another Level.</summary>
    public static ToyArtException CriticalPreviewWrongLevel(string level, string roomLevel) => new(
        ToyArtErrorCodes.CriticalPreviewWrongLevel,
        "Preview for another Level",
        $"The preview is for Level \"{level}\", but the Room plays \"{roomLevel}\".",
        "A Room previews only the Level it plays.",
        "Send the preview from the Room that plays the Level, or change the Room's Level first.");
}
