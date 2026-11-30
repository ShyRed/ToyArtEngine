using System.Security.Claims;
using System.Text.Encodings.Web;
using Microsoft.AspNetCore.Authentication;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;
using ToyArtEngine.Server.Auth;
using ToyArtEngine.Server.Storage;
using ToyArtEngine.Server.Tests.TestServer;
using Xunit;

namespace ToyArtEngine.Server.Tests.Projects;

/// <summary>
/// A test host for the Project content routes (documents and Assets) that does not depend on the
/// sign-in flow: requests authenticate with the header <c>X-Test-Account: &lt;account id&gt;</c>, and
/// the three policies the routes name (<see cref="ToyArtPolicies.Player"/>, <see cref="ToyArtPolicies.ProjectViewer"/>,
/// <see cref="ToyArtPolicies.ProjectEditor"/>) only require such an Account. The policies' own rules are
/// tested with the auth stream's tests; these hosts test what the routes do once a request is allowed.
/// </summary>
public class ContentTestHost : ToyArtTestHost
{
    /// <summary>The header that names the signed-in Account.</summary>
    public const string AccountHeader = "X-Test-Account";

    private const string TestScheme = "ContentTest";

    /// <summary>A host in database mode (the Testing default) whose content folder is the read-only base.</summary>
    public ContentTestHost()
        : this(null)
    {
    }

    /// <summary>A host with extra settings (keys like <c>ToyArt:Project:Storage</c>).</summary>
    /// <param name="settings">Settings applied after the defaults.</param>
    protected ContentTestHost(IReadOnlyDictionary<string, string?>? settings)
        : base(settings)
    {
    }

    /// <summary>Creates an Account row and a client that acts as it.</summary>
    /// <returns>The client and the Account id; the caller disposes it.</returns>
    public async Task<ContentSession> SignedInClientAsync()
    {
        var accountId = Guid.CreateVersion7().ToString("D");
        var now = DateTimeOffset.UtcNow;
        var repository = Services.GetRequiredService<AccountRepository>();
        Assert.True(await repository.InsertAsync(
            new AccountRecord(accountId, null, "Tester", null, ["player"], now, now), CancellationToken.None));
        var client = CreateClient();
        client.DefaultRequestHeaders.Add(AccountHeader, accountId);
        return new ContentSession(client, accountId);
    }

    /// <inheritdoc/>
    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        base.ConfigureWebHost(builder);
        builder.ConfigureTestServices(services =>
        {
            services.AddAuthentication().AddScheme<AuthenticationSchemeOptions, HeaderAuthenticationHandler>(TestScheme, _ => { });
            services.AddAuthorization(options =>
            {
                foreach (var policy in new[] { ToyArtPolicies.Player, ToyArtPolicies.ProjectViewer, ToyArtPolicies.ProjectEditor })
                {
                    options.AddPolicy(policy, rule => rule.AddAuthenticationSchemes(TestScheme).RequireAuthenticatedUser());
                }
            });
        });
    }

    /// <summary>Authenticates <c>X-Test-Account</c> as that Account (NameIdentifier claim).</summary>
    private sealed class HeaderAuthenticationHandler(
        IOptionsMonitor<AuthenticationSchemeOptions> options, ILoggerFactory logger, UrlEncoder encoder)
        : AuthenticationHandler<AuthenticationSchemeOptions>(options, logger, encoder)
    {
        protected override Task<AuthenticateResult> HandleAuthenticateAsync()
        {
            var accountId = Request.Headers[AccountHeader].ToString();
            if (accountId.Length == 0)
            {
                return Task.FromResult(AuthenticateResult.NoResult());
            }

            var identity = new ClaimsIdentity([new Claim(ClaimTypes.NameIdentifier, accountId)], TestScheme);
            return Task.FromResult(AuthenticateResult.Success(new AuthenticationTicket(new ClaimsPrincipal(identity), TestScheme)));
        }
    }
}

/// <summary>A client that acts as one Account of a <see cref="ContentTestHost"/>.</summary>
/// <param name="Client">The client; it sends <c>X-Test-Account</c>.</param>
/// <param name="AccountId">The Account id.</param>
public sealed record ContentSession(HttpClient Client, string AccountId) : IDisposable
{
    /// <inheritdoc/>
    public void Dispose() => Client.Dispose();
}

/// <summary>A <see cref="ContentTestHost"/> in files mode (the Development default): documents and uploads go to the content folder.</summary>
public sealed class FilesModeTestHost : ContentTestHost
{
    /// <summary>Files mode over the host's temp content folder.</summary>
    public FilesModeTestHost()
        : base(new Dictionary<string, string?> { ["ToyArt:Project:Storage"] = "files" })
    {
    }
}

/// <summary>A <see cref="ContentTestHost"/> in database mode (explicit).</summary>
public sealed class DatabaseModeTestHost : ContentTestHost
{
    /// <summary>Database mode over the host's temp content folder as the read-only base.</summary>
    public DatabaseModeTestHost()
        : base(new Dictionary<string, string?> { ["ToyArt:Project:Storage"] = "database" })
    {
    }
}
