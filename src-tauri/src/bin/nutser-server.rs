fn main() {
    if let Err(error) = nutser_lib::server::run() {
        eprintln!("[nutser-server] {error}");
        std::process::exit(1);
    }
}
