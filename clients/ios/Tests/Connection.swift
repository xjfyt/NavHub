import Foundation

@main
struct ConnectionChecks {
    static func main() async throws {
        let home = "http://127.0.0.1:18765/"
        try await Instance(home)!.check()
        do {
            try await Instance(home + "away")!.check()
            fatalError("The connection check followed a redirect to another origin")
        } catch CheckError.redirect(let target) {
            precondition(target == "127.0.0.1:18766")
        }
        do {
            try await Instance(home + "unavailable")!.check()
            fatalError("HTTP 503 should not be treated as a valid homepage")
        } catch CheckError.badStatus(503) {}
        do {
            try await Instance("http://127.0.0.1:18766/")!.check()
            fatalError("HTML rather than auth status JSON should be rejected")
        } catch CheckError.unexpected {}
        print("Passed connection, cross-origin redirect, HTTP 503 and invalid instance checks")
    }
}
