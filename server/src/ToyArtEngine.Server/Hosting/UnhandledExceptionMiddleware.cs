using Microsoft.AspNetCore.Http;
using Microsoft.Extensions.Hosting;
using Microsoft.Extensions.Logging;
using ToyArtEngine.Server.Diagnostics;

namespace ToyArtEngine.Server.Hosting;

/// <summary>
/// Step 3 of the pipeline (§4.2): an exception that escapes an endpoint becomes a 500 problem
/// (TAE8504) and one error log. Outside Development the body never carries the exception text or a
/// stack trace; in Development the detail adds the exception for quicker debugging.
/// </summary>
internal sealed partial class UnhandledExceptionMiddleware(RequestDelegate next, IHostEnvironment environment, ILoggerFactory loggerFactory)
{
    private readonly ILogger _logger = loggerFactory.CreateLogger(ToyArtLogCategories.Server);

    /// <summary>Runs the rest of the pipeline and answers its unhandled exception.</summary>
    /// <param name="context">The request context.</param>
    /// <returns>The completed answer.</returns>
    public async Task InvokeAsync(HttpContext context)
    {
        ArgumentNullException.ThrowIfNull(context);
        try
        {
            await next(context).ConfigureAwait(false);
        }
        catch (Exception exception) when (!context.RequestAborted.IsCancellationRequested || exception is not OperationCanceledException)
        {
            var error = ServerErrors.UnhandledServerError(context.TraceIdentifier);
            LogUnhandled(_logger, exception, error.Code, context.Request.Method, context.Request.Path.Value ?? "/", context.TraceIdentifier);
            if (context.Response.HasStarted)
            {
                // Too late for a problem body; abort so the client sees a broken answer, not a truncated one.
                context.Abort();
                return;
            }

            context.Response.Clear();
            var problem = ProblemResults.Create(error);
            if (environment.IsDevelopment())
            {
                problem = problem with { Detail = problem.Detail + "\nDevelopment only: " + exception };
            }

            context.Response.StatusCode = problem.Status;
            await context.Response.WriteAsJsonAsync(
                problem,
                ToyArtJsonContext.Default.ToyArtProblem,
                ProblemResults.ContentType,
                context.RequestAborted).ConfigureAwait(false);
        }
    }

    [LoggerMessage(Level = LogLevel.Error, Message = "{Code} Unhandled exception for {Method} {Path} (trace {TraceId})")]
    private static partial void LogUnhandled(ILogger logger, Exception exception, string code, string method, string path, string traceId);
}
