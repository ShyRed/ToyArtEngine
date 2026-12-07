using Microsoft.AspNetCore.Builder;
using Microsoft.AspNetCore.Http;
using Microsoft.AspNetCore.Routing;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Diagnostics;
using ToyArtEngine.Server.Hosting;
using ToyArtEngine.Server.Storage;

namespace ToyArtEngine.Server.Accounts;

/// <summary>
/// Maps <c>/api/account</c> and <c>/api/account/settings</c> (§9.7, policy <see cref="ToyArtPolicies.Player"/>).
/// Called by MapToyArtEngine; the <c>/api/admin/*</c> routes of <see cref="AdminEndpoints"/> are mapped
/// on the admin route group (M17 §7.1).
/// </summary>
internal static class AccountEndpoints
{
    /// <summary>Maps the routes of this feature.</summary>
    /// <param name="endpoints">The application's endpoint route builder.</param>
    public static void Map(IEndpointRouteBuilder endpoints)
    {
        ArgumentNullException.ThrowIfNull(endpoints);
        var account = endpoints.MapGroup("/api/account").RequireAuthorization(ToyArtPolicies.Player);
        account.MapGet("", GetAccountAsync);
        account.MapPatch("", UpdateAccountAsync);
        account.MapGet("/settings", GetSettingsAsync);
        account.MapPut("/settings", PutSettingsAsync);
    }

    /// <summary>Writes an Account as <see cref="AccountDto"/> with status 200.</summary>
    /// <param name="context">The current request.</param>
    /// <param name="account">The Account.</param>
    /// <returns>The write.</returns>
    public static Task WriteAccountAsync(HttpContext context, AccountRecord account)
    {
        ArgumentNullException.ThrowIfNull(context);
        context.Response.StatusCode = StatusCodes.Status200OK;
        context.Response.Headers.CacheControl = "no-store";
        return context.Response.WriteAsJsonAsync(
            AccountRules.ToDto(account), ToyArtJsonContext.Default.AccountDto, cancellationToken: context.RequestAborted);
    }

    private static async Task GetAccountAsync(HttpContext context)
    {
        var account = await FindSignedInAsync(context).ConfigureAwait(false);
        await (account is null
            ? ProblemResults.WriteAsync(context, ServerErrors.NotAuthenticated())
            : WriteAccountAsync(context, account)).ConfigureAwait(false);
    }

    private static async Task UpdateAccountAsync(HttpContext context)
    {
        var body = await RequestBodies.ReadAsync(context.Request, ToyArtJsonContext.Default.UpdateAccountRequest).ConfigureAwait(false);
        var problems = new List<ToyArtProblemItem>();
        var displayName = AccountRules.CheckDisplayName(body?.DisplayName, problems);
        if (problems.Count > 0)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.InvalidAccountField(), problems).ConfigureAwait(false);
            return;
        }

        var accounts = context.RequestServices.GetRequiredService<AccountRepository>();
        var accountId = ToyArtClaims.AccountId(context.User);
        await accounts.UpdateDisplayNameAsync(accountId, displayName, context.RequestAborted).ConfigureAwait(false);
        await GetAccountAsync(context).ConfigureAwait(false);
    }

    private static async Task GetSettingsAsync(HttpContext context)
    {
        var services = context.RequestServices;
        var projectId = services.GetRequiredService<IOptions<ToyArtOptions>>().Value.Project.Id;
        var settings = await services.GetRequiredService<AccountSettingsRepository>()
            .GetAsync(ToyArtClaims.AccountId(context.User), projectId, context.RequestAborted).ConfigureAwait(false);
        context.Response.Headers.CacheControl = "no-store";
        if (settings is null)
        {
            context.Response.StatusCode = StatusCodes.Status204NoContent;
            return;
        }

        context.Response.StatusCode = StatusCodes.Status200OK;
        context.Response.ContentType = "application/json; charset=utf-8";
        await context.Response.WriteAsync(settings.Document, context.RequestAborted).ConfigureAwait(false);
    }

    private static async Task PutSettingsAsync(HttpContext context)
    {
        var services = context.RequestServices;
        var body = await RequestBodies.ReadBytesAsync(context.Request, AccountSettingsCheck.MaxBytes).ConfigureAwait(false);
        var check = AccountSettingsCheck.Check(body);
        if (check.CanonicalText is not { } canonicalText)
        {
            await ProblemResults.WriteAsync(context, ServerErrors.InvalidAccountSettings(check.Reason!)).ConfigureAwait(false);
            return;
        }

        var projectId = services.GetRequiredService<IOptions<ToyArtOptions>>().Value.Project.Id;
        var now = services.GetRequiredService<TimeProvider>().GetUtcNow();
        var record = new AccountSettingsRecord(ToyArtClaims.AccountId(context.User), projectId, canonicalText, now);
        await services.GetRequiredService<AccountSettingsRepository>().PutAsync(record, context.RequestAborted).ConfigureAwait(false);
        context.Response.StatusCode = StatusCodes.Status204NoContent;
    }

    private static Task<AccountRecord?> FindSignedInAsync(HttpContext context) =>
        context.RequestServices.GetRequiredService<AccountRepository>()
            .FindByIdAsync(ToyArtClaims.AccountId(context.User), context.RequestAborted);
}
