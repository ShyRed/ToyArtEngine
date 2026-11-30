// The ToyGame server: hosting, Accounts, Project Documents, Assets and health checks come from
// ToyArtEngine.Server. In Release builds the built client (client/dist/) is embedded in this
// assembly and served by UseEmbeddedClient; in Development the server starts Vite in client/ and
// proxies it instead.
var builder = WebApplication.CreateSlimBuilder(args);
builder.AddToyArtEngine().UseEmbeddedClient(typeof(Program).Assembly);
var app = builder.Build();
app.MapToyArtEngine();
app.Run();

/// <summary>Entry point; public and partial so integration tests can use WebApplicationFactory.</summary>
public partial class Program;
