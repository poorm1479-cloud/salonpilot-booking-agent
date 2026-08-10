import "@/components/book/book.css";

export default function BookNotFound() {
  return (
    <div className="bk-empty">
      <div>
        <h1>Page not found</h1>
        <p>This booking link is unavailable or no longer active.</p>
      </div>
    </div>
  );
}
