//! One parsed request and one rendered answer: the server speaks a single HTTP/1.1 exchange and
//! closes, so nothing about framing has to be tracked between requests.

pub struct Answer {
    pub status: &'static str,
    pub location: Option<&'static str>,
    pub content_type: Option<&'static str>,
    pub extra_headers: Vec<(&'static str, String)>,
    pub body: Vec<u8>,
}

pub struct Request {
    pub method: String,
    pub target: String,
    headers: Vec<(String, String)>,
    pub body: Vec<u8>,
}

impl Request {
    pub fn new(
        method: String,
        target: String,
        headers: Vec<(String, String)>,
        body: Vec<u8>,
    ) -> Self {
        Request {
            method,
            target,
            headers,
            body,
        }
    }

    pub fn header(&self, name: &str) -> Option<&str> {
        self.headers
            .iter()
            .find(|(header, _)| header.eq_ignore_ascii_case(name))
            .map(|(_, value)| value.as_str())
    }

    pub fn path(&self) -> &str {
        self.target.split('?').next().unwrap_or(&self.target)
    }

    pub fn query(&self) -> Query<'_> {
        Query(
            self.target
                .split_once('?')
                .map(|(_, query)| query)
                .unwrap_or(""),
        )
    }
}

/// The search parameters a handler reads, with the panel's `URLSearchParams.get` semantics.
pub struct Query<'a>(&'a str);

impl Query<'_> {
    pub fn get(&self, name: &str) -> Option<String> {
        for pair in self.0.split('&') {
            let (key, value) = pair.split_once('=').unwrap_or((pair, ""));
            if crate::json::percent_decode(key) == name {
                return Some(crate::json::percent_decode(value));
            }
        }
        None
    }
}

impl Answer {
    pub fn json(status: &'static str, body: String) -> Self {
        Answer {
            status,
            location: None,
            content_type: Some("application/json"),
            extra_headers: Vec::new(),
            body: body.into_bytes(),
        }
    }

    /// A body with its own content type and headers: the credential download answers CSV, not JSON.
    pub fn body(
        status: &'static str,
        content_type: &'static str,
        headers: Vec<(&'static str, String)>,
        body: Vec<u8>,
    ) -> Self {
        Answer {
            status,
            location: None,
            content_type: Some(content_type),
            extra_headers: headers,
            body,
        }
    }

    /// The panel's `apiError({ message, status: 400 })`: one validation message, no extra field.
    pub fn refused(message: &str) -> Self {
        Answer::json(
            "400 Bad Request",
            format!(
                "{{\"success\":false,\"error\":{}}}",
                crate::json::string(message)
            ),
        )
    }

    pub fn empty(status: &'static str) -> Self {
        Answer {
            status,
            location: None,
            content_type: None,
            extra_headers: Vec::new(),
            body: Vec::new(),
        }
    }

    pub fn rendered(&self) -> Vec<u8> {
        let mut out = format!("HTTP/1.1 {}\r\n", self.status).into_bytes();
        if let Some(location) = self.location {
            out.extend_from_slice(format!("Location: {location}\r\n").as_bytes());
        }
        if let Some(content_type) = self.content_type {
            out.extend_from_slice(format!("Content-Type: {content_type}\r\n").as_bytes());
        }
        for (name, value) in &self.extra_headers {
            out.extend_from_slice(format!("{name}: {value}\r\n").as_bytes());
        }
        out.extend_from_slice(
            format!(
                "Content-Length: {}\r\nConnection: close\r\n\r\n",
                self.body.len()
            )
            .as_bytes(),
        );
        out.extend_from_slice(&self.body);
        out
    }
}
