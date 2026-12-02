using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Generation.Critical.BuiltIn;

/// <summary>Reading earlier step outputs and reporting bad params for the built-in Generators.</summary>
internal static class BuiltInInputs
{
    /// <summary>
    /// The output of the earlier step a param names, or null when the param is empty. TAE8944 when
    /// the step has no output or it is not a <typeparamref name="T"/>.
    /// </summary>
    /// <typeparam name="T">The expected Critical Data type.</typeparam>
    /// <param name="context">The generation context.</param>
    /// <param name="generator">The reading Generator (<c>name@version</c>) for the message.</param>
    /// <param name="param">The param that names the step.</param>
    /// <param name="expected">What the step should be, e.g. "a layout step".</param>
    /// <returns>The earlier output, or null.</returns>
    public static T? Earlier<T>(CriticalGenerationContext context, string generator, string param, string expected)
        where T : class
    {
        var stepId = context.Params.String(param);
        if (stepId.Length == 0)
        {
            return null;
        }

        if (context.Earlier.TryGetValue(stepId, out var payload) && payload.Data is T data)
        {
            return data;
        }

        throw Invalid(context, generator, [$"{param} names \"{stepId}\", which is not {expected} before \"{context.StepId}\""]);
    }

    /// <summary>TAE8944 for a step whose params cannot run, listing every problem.</summary>
    /// <param name="context">The generation context.</param>
    /// <param name="generator">The Generator (<c>name@version</c>).</param>
    /// <param name="problems">Every problem.</param>
    /// <returns>The exception to throw.</returns>
    public static CriticalGenerationException Invalid(CriticalGenerationContext context, string generator, IEnumerable<string> problems) =>
        new(ToyArtErrorCodes.InvalidLevelRecipe,
            $"Step \"{context.StepId}\" ({generator}) cannot run: {string.Join("; ", problems)}.");
}
