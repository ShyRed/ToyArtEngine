namespace ToyArtEngine.Server.Generation.Critical.Internal;

/// <summary>
/// Checks a Generator's payload before it is cached or sent (M12 contract §8.4). The generation
/// service runs every registered validator on every generated payload; any problem fails the
/// request with TAE8945. The built-in validator (<c>BuiltIn.BuiltInOutputValidator</c>) checks the
/// built-in tags and ignores the others; Game payloads are only size-checked.
/// </summary>
internal interface ICriticalOutputValidator
{
    /// <summary>The problems of one payload; empty when it is valid or not this validator's tag.</summary>
    /// <param name="context">The context the payload was generated in (its params and earlier outputs).</param>
    /// <param name="payload">The generated payload.</param>
    /// <returns>Every problem found.</returns>
    IReadOnlyList<string> Validate(CriticalGenerationContext context, CriticalPayload payload);
}
