using System.Globalization;

namespace ToyArtEngine.Server.Configuration;

/// <summary>
/// The M12 part of <see cref="ToyArtOptionsValidator"/> (contract §7.2): <c>ToyArt:Generation</c>.
/// Every problem goes into the one TAE8503.
/// </summary>
internal static class GenerationOptionsValidation
{
    /// <summary>Adds every <c>Generation</c> problem of <paramref name="options"/> to <paramref name="problems"/>.</summary>
    /// <param name="problems">The validator's problem list.</param>
    /// <param name="options">The bound root options.</param>
    public static void Collect(List<(string Path, string Message)> problems, ToyArtOptions options)
    {
        ArgumentNullException.ThrowIfNull(problems);
        ArgumentNullException.ThrowIfNull(options);
        var generation = options.Generation ?? new GenerationOptions();
        if (generation.Workers is < 1 or > 16)
        {
            problems.Add(("Generation:Workers", Format($"must be between 1 and 16, got {generation.Workers}")));
        }

        if (generation.LiveDebounce < TimeSpan.Zero || generation.LiveDebounce > TimeSpan.FromSeconds(5))
        {
            problems.Add(("Generation:LiveDebounce", Format($"must be between 0 and 5000 ms, got {generation.LiveDebounce}")));
        }

        if (generation.StepTimeout < TimeSpan.FromSeconds(1) || generation.StepTimeout > TimeSpan.FromSeconds(120))
        {
            problems.Add(("Generation:StepTimeout", Format($"must be between 1 and 120 s, got {generation.StepTimeout}")));
        }

        if (generation.MaxPayloadBytes is < 1 or > GenerationOptions.MaxPayloadLimit)
        {
            problems.Add(("Generation:MaxPayloadBytes", Format($"must be between 1 and {GenerationOptions.MaxPayloadLimit}, got {generation.MaxPayloadBytes}")));
        }

        if (!(generation.SpawnCharacterHeight is >= 0.2 and <= 10))
        {
            problems.Add(("Generation:SpawnCharacterHeight", Format($"must be between 0.2 and 10 m, got {generation.SpawnCharacterHeight}")));
        }
    }

    private static string Format(FormattableString text) => text.ToString(CultureInfo.InvariantCulture);
}
