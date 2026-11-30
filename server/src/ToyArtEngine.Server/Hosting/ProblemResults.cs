using System.Globalization;
using Microsoft.AspNetCore.Http;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// Turns a <see cref="ToyArtException"/> into a <see cref="ToyArtProblem"/> answer (§4.4). The HTTP
/// status comes from <see cref="ServerErrors.StatusCodeOf"/>, so every code answers the same status everywhere.
/// </summary>
internal static class ProblemResults
{
    /// <summary>Content type of every error response.</summary>
    public const string ContentType = "application/problem+json";

    /// <summary>The docs URL prefix of a problem's <c>type</c>.</summary>
    public const string DocsBaseUrl = "https://github.com/ShyRed/ToyArtEngine/blob/main/";

    /// <summary>The problem body of an error.</summary>
    /// <param name="error">The error; its what/Why/Fix text becomes <c>detail</c>.</param>
    /// <param name="problems">Validation problems, or null.</param>
    /// <param name="retryAfterSeconds">Seconds until a retry may succeed (429 answers), or null.</param>
    public static ToyArtProblem Create(
        ToyArtException error,
        IReadOnlyList<ToyArtProblemItem>? problems = null,
        int? retryAfterSeconds = null)
    {
        ArgumentNullException.ThrowIfNull(error);
        var detail = error.What + "\nWhy: " + error.Why + "\nFix: " + error.Fix;
        return new ToyArtProblem(
            DocsBaseUrl + error.Docs,
            error.Title,
            ServerErrors.StatusCodeOf(error.Code),
            error.Code,
            detail,
            problems is { Count: > 0 } ? problems : null,
            retryAfterSeconds);
    }

    /// <summary>An <see cref="IResult"/> that writes the problem of an error (for minimal-API handlers).</summary>
    public static IResult Problem(
        ToyArtException error,
        IReadOnlyList<ToyArtProblemItem>? problems = null,
        int? retryAfterSeconds = null) =>
        new ProblemResult(Create(error, problems, retryAfterSeconds));

    /// <summary>Writes the problem of an error to a response (for plain <c>RequestDelegate</c>s and middleware).</summary>
    public static Task WriteAsync(
        HttpContext context,
        ToyArtException error,
        IReadOnlyList<ToyArtProblemItem>? problems = null,
        int? retryAfterSeconds = null)
    {
        ArgumentNullException.ThrowIfNull(context);
        return WriteProblemAsync(context, Create(error, problems, retryAfterSeconds));
    }

    private static Task WriteProblemAsync(HttpContext context, ToyArtProblem problem)
    {
        context.Response.StatusCode = problem.Status;
        if (problem.RetryAfterSeconds is { } seconds)
        {
            context.Response.Headers.RetryAfter = seconds.ToString(CultureInfo.InvariantCulture);
        }

        return context.Response.WriteAsJsonAsync(
            problem,
            ToyArtJsonContext.Default.ToyArtProblem,
            ContentType,
            context.RequestAborted);
    }

    private sealed class ProblemResult(ToyArtProblem problem) : IResult, IStatusCodeHttpResult
    {
        public int? StatusCode => problem.Status;

        public Task ExecuteAsync(HttpContext httpContext) => WriteProblemAsync(httpContext, problem);
    }
}
