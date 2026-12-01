// The ToyGame server: hosting, Accounts, Project Documents, Assets, Rooms, persistence and health
// checks come from ToyArtEngine.Server. The Game adds its protocol and Rule Handlers
// (Rules/ToyGameRules.cs; the protocol is generated from ../protocol/schema.ts). In Release builds
// the built client (client/dist/) is embedded in this assembly and served by UseEmbeddedClient; in
// Development the server starts Vite in client/ and proxies it instead.
using ToyGame.Server.Rules;

var builder = WebApplication.CreateSlimBuilder(args);
builder.AddToyArtEngine().UseEmbeddedClient(typeof(Program).Assembly).AddToyGameRules();
var app = builder.Build();
app.MapToyArtEngine();
app.Run();

/// <summary>Entry point; public and partial so integration tests can use WebApplicationFactory.</summary>
public partial class Program;
