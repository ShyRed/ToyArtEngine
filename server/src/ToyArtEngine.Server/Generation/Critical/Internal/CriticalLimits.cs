using System.Text.RegularExpressions;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// The wire limits of Critical Data (<c>protocol/schema.ts</c>: <c>CriticalData</c>,
/// <c>CriticalOutput</c>, <c>CriticalUnavailable</c>, <c>CriticalParamsResult</c>), checked where
/// the data is made: the encoder drops a message that breaks them, so it must never be built.
/// </summary>
internal static partial class CriticalLimits
{
    /// <summary>The most critical steps a Level Recipe has (<c>CriticalData.outputs</c> holds 16).</summary>
    public const int MaxCriticalSteps = 16;

    /// <summary>The longest step id (<c>CriticalOutput.stepId</c>).</summary>
    public const int MaxStepIdLength = 32;

    /// <summary>The longest Critical Generator name (<c>CriticalOutput.generator</c>).</summary>
    public const int MaxGeneratorNameLength = 64;

    /// <summary>The longest error code (<c>CriticalUnavailable.code</c>, <c>CriticalParamsResult.code</c>).</summary>
    public const int MaxCodeLength = 16;

    /// <summary>True when <paramref name="name"/> is a camelCase name of at most <see cref="MaxGeneratorNameLength"/> characters.</summary>
    /// <param name="name">The Generator name.</param>
    /// <returns>True when it is a valid Generator name.</returns>
    public static bool IsGeneratorName(string? name) =>
        name is { Length: > 0 and <= MaxGeneratorNameLength } && CamelCase().IsMatch(name);

    /// <summary>
    /// The code a wire message carries for <paramref name="code"/>: itself when it fits
    /// (<see cref="MaxCodeLength"/> characters; a Game Generator may use its own codes), else TAE8946
    /// (the Game's code then goes into the message, see <see cref="WireMessage"/>).
    /// </summary>
    /// <param name="code">The error code.</param>
    /// <returns>A code of at most <see cref="MaxCodeLength"/> characters.</returns>
    public static string WireCode(string? code) =>
        code is null ? "" : code.Length <= MaxCodeLength ? code : ToyArtErrorCodes.CriticalGeneratorFailed;

    /// <summary>The message a wire message carries: <paramref name="message"/>, prefixed with a Game's own code when <see cref="WireCode"/> replaced it.</summary>
    /// <param name="code">The error code.</param>
    /// <param name="message">The error message.</param>
    /// <returns>The message to send.</returns>
    public static string WireMessage(string? code, string message) =>
        code is null || code.Length <= MaxCodeLength ? message : $"[{code}] {message}";

    [GeneratedRegex("^[a-z][a-zA-Z0-9]*$")]
    private static partial Regex CamelCase();
}
