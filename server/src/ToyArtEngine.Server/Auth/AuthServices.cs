using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Authorization;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using ToyArtEngine.Server.Accounts;
using ToyArtEngine.Server.Configuration;

namespace ToyArtEngine.Server.Auth;

/// <summary>
/// Registers the auth services (§9): the <c>"ToyArt"</c> scheme as the default, the
/// <see cref="ToyArtPolicies"/>, the built-in "password" provider, tokens, the login throttle and
/// problem answers for failed authorization. Called by AddToyArtEngine. The admin policy
/// authenticates through the Admin API Key scheme, which the admin services register (M17 §7.1).
/// </summary>
internal static class AuthServices
{
    /// <summary>Adds the services of this feature.</summary>
    /// <param name="engine">The engine builder.</param>
    public static void Add(ToyArtEngineBuilder engine)
    {
        ArgumentNullException.ThrowIfNull(engine);
        var services = engine.Services;
        services.TryAddSingleton(TimeProvider.System);
        services.AddSingleton(provider => new SigningKeys(provider.GetRequiredService<SigningKeyResolver>()));
        services.AddSingleton<AccessTokens>();
        services.AddSingleton<RefreshTokens>();
        services.AddSingleton<LoginThrottle>();
        services.AddSingleton<PasswordPolicy>();
        services.AddSingleton<AuthSessions>();
        services.AddSingleton<IAccountLinks, AccountLinks>();
        services.AddSingleton<PasswordAuthProvider>();
        services.AddSingleton<IAuthProvider>(provider => provider.GetRequiredService<PasswordAuthProvider>());
        services.AddSingleton<AuthProviderRegistry>();

        services.AddAuthentication(ToyArtAuthenticationHandler.SchemeName)
            .AddScheme<AuthenticationSchemeOptions, ToyArtAuthenticationHandler>(ToyArtAuthenticationHandler.SchemeName, null);
        services.AddSingleton<IAuthorizationHandler, ProjectPermissionHandler>();
        services.AddSingleton<IAuthorizationMiddlewareResultHandler, AuthorizationProblems>();
        services.AddAuthorizationBuilder()
            .AddPolicy(ToyArtPolicies.Player, policy => Signed(policy))
            .AddPolicy(ToyArtPolicies.Admin, policy => AdminSigned(policy).RequireRole(AccountRules.AdminRole))
            .AddPolicy(ToyArtPolicies.ProjectViewer, policy => Signed(policy).AddRequirements(new ProjectPermissionRequirement(Write: false)))
            .AddPolicy(ToyArtPolicies.ProjectEditor, policy => Signed(policy).AddRequirements(new ProjectPermissionRequirement(Write: true)));
    }

    private static AuthorizationPolicyBuilder Signed(AuthorizationPolicyBuilder policy) =>
        policy.AddAuthenticationSchemes(ToyArtAuthenticationHandler.SchemeName).RequireAuthenticatedUser();

    /// <summary>
    /// The admin policy's only scheme is the Admin API Key scheme (M17 §7.1), which forwards to the
    /// bearer scheme without a key header: with both schemes listed, a wrong key next to a valid admin
    /// token would pass.
    /// </summary>
    private static AuthorizationPolicyBuilder AdminSigned(AuthorizationPolicyBuilder policy) =>
        policy.AddAuthenticationSchemes(Admin.AdminApiKeyHandler.SchemeName).RequireAuthenticatedUser();
}
