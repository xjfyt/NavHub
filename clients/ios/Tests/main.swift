import Foundation
struct Sample: Decodable {
    let input: String
    let expected: String?
    let debug: String?
}
let data = try Data(contentsOf: URL(fileURLWithPath: "../shared/instances.json"))
let samples = try JSONDecoder().decode([Sample].self, from: data)
for item in samples {
    #if DEBUG
    let expected = item.debug ?? item.expected
    #else
    let expected = item.expected
    #endif
    precondition(Instance(item.input)?.url.absoluteString == expected, item.input)
}
let demo = Instance.demo
precondition(demo.contains(demo.url))
precondition(demo.contains(demo.url.appendingPathComponent("assets")))
precondition(!demo.contains(URL(string: "https://xjfyt.github.io/NavHub2/")!))
precondition(!demo.contains(URL(string: "https://xjfyt.github.io:4430/NavHub/")!))
precondition(demo.profile != Instance("https://xjfyt.github.io/B/")!.profile)
print("Passed \(samples.count) server URLs and 5 routing/profile checks")
