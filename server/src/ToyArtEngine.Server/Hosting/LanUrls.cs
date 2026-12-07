using System.Net;
using System.Net.NetworkInformation;
using System.Net.Sockets;

namespace ToyArtEngine.Server.Hosting;

/// <summary>One unicast address of a network interface, as <see cref="LanUrls"/> needs it.</summary>
/// <param name="Address">The address.</param>
/// <param name="InterfaceUp">True when the interface's operational status is up.</param>
/// <param name="LoopbackInterface">True for a loopback interface.</param>
internal readonly record struct InterfaceAddress(IPAddress Address, bool InterfaceUp, bool LoopbackInterface);

/// <summary>
/// The pure part of the LAN URL log (M17 contract §6): which server addresses bind all interfaces,
/// which interface addresses a phone or a second PC on the LAN can reach, and the URLs they make.
/// </summary>
internal static class LanUrls
{
    /// <summary>The hosts that mean "every interface" in a server address.</summary>
    private static readonly string[] WildcardHosts = ["0.0.0.0", "[::]", "+", "*"];

    /// <summary>
    /// The LAN URLs: one per wildcard address in <paramref name="serverAddresses"/> and per LAN
    /// address, keeping the address's scheme and port, without duplicates, in input order.
    /// </summary>
    /// <param name="serverAddresses">The bound addresses (<c>IServerAddressesFeature.Addresses</c>).</param>
    /// <param name="interfaces">Every unicast address of every interface.</param>
    /// <returns>URLs such as <c>http://192.168.1.20:5000</c>.</returns>
    public static IReadOnlyList<string> For(IEnumerable<string> serverAddresses, IEnumerable<InterfaceAddress> interfaces)
    {
        ArgumentNullException.ThrowIfNull(serverAddresses);
        ArgumentNullException.ThrowIfNull(interfaces);
        var lanAddresses = interfaces.Where(IsLanAddress).Select(entry => entry.Address).Distinct().ToList();
        var urls = new List<string>();
        foreach (var serverAddress in serverAddresses)
        {
            if (!TryParseWildcard(serverAddress, out var scheme, out var port))
            {
                continue;
            }

            foreach (var address in lanAddresses)
            {
                var url = $"{scheme}://{address}:{port}";
                if (!urls.Contains(url, StringComparer.Ordinal))
                {
                    urls.Add(url);
                }
            }
        }

        return urls;
    }

    /// <summary>
    /// Parses <c>scheme://host:port[/path]</c> and succeeds only when the host binds all interfaces
    /// (<c>0.0.0.0</c>, <c>[::]</c>, <c>+</c> or <c>*</c>) and the port is a number.
    /// </summary>
    /// <param name="serverAddress">One server address.</param>
    /// <param name="scheme">The lower-case scheme.</param>
    /// <param name="port">The port.</param>
    /// <returns>Whether the address is a wildcard address with a port.</returns>
    public static bool TryParseWildcard(string serverAddress, out string scheme, out int port)
    {
        scheme = "";
        port = 0;
        var separator = serverAddress.IndexOf("://", StringComparison.Ordinal);
        if (separator <= 0)
        {
            return false;
        }

        var rest = serverAddress[(separator + 3)..];
        var slash = rest.IndexOf('/', StringComparison.Ordinal);
        var authority = slash < 0 ? rest : rest[..slash];
        var colon = authority.LastIndexOf(':');
        if (colon <= 0 || !int.TryParse(authority[(colon + 1)..], System.Globalization.CultureInfo.InvariantCulture, out port) || port is <= 0 or > 65535)
        {
            port = 0;
            return false;
        }

        var host = authority[..colon];
        if (!WildcardHosts.Contains(host, StringComparer.Ordinal))
        {
            port = 0;
            return false;
        }

        scheme = serverAddress[..separator].ToLowerInvariant();
        return true;
    }

    /// <summary>
    /// True for an up, non-loopback, IPv4 address that is not link-local (169.254.0.0/16, which other
    /// devices cannot reach without the same self-assigned network).
    /// </summary>
    /// <param name="entry">One interface address.</param>
    /// <returns>Whether the address goes into a LAN URL.</returns>
    public static bool IsLanAddress(InterfaceAddress entry)
    {
        if (!entry.InterfaceUp || entry.LoopbackInterface || entry.Address.AddressFamily != AddressFamily.InterNetwork)
        {
            return false;
        }

        if (IPAddress.IsLoopback(entry.Address))
        {
            return false;
        }

        var bytes = entry.Address.GetAddressBytes();
        var linkLocal = bytes[0] == 169 && bytes[1] == 254;
        var unusable = bytes[0] == 0 || bytes[0] >= 224;
        return !linkLocal && !unusable;
    }

    /// <summary>Every unicast address of every interface of this machine.</summary>
    /// <returns>The addresses; empty when the OS does not answer.</returns>
    public static IReadOnlyList<InterfaceAddress> FromThisMachine()
    {
        var result = new List<InterfaceAddress>();
        try
        {
            foreach (var networkInterface in NetworkInterface.GetAllNetworkInterfaces())
            {
                var up = networkInterface.OperationalStatus == OperationalStatus.Up;
                var loopback = networkInterface.NetworkInterfaceType == NetworkInterfaceType.Loopback;
                foreach (var unicast in networkInterface.GetIPProperties().UnicastAddresses)
                {
                    result.Add(new InterfaceAddress(unicast.Address, up, loopback));
                }
            }
        }
        catch (NetworkInformationException)
        {
            // No interface list (some containers): no LAN URL.
        }

        return result;
    }
}
