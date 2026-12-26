# syntax=docker/dockerfile:1

# Base image (ubuntu:noble or debian:bookworm); never apt-upgraded in-build.
# Base-image policy (docs/decisions/image-digest-pinning.md): the default carries tag+digest
# so `FROM ${BASE_IMAGE}` resolves to fixed bits, and package drift is handled by bumping the
# digest (Renovate's dockerfile manager) rather than by an in-build upgrade. An operator
# override via --build-arg BASE_IMAGE=... must carry its own tag AND @sha256 digest; a bare
# tag here would reintroduce the float this pin removes.
ARG BASE_IMAGE=ubuntu:noble@sha256:541f4bc68ba6724c7bbf055e3f8e9fd1be134f690a5521a22e7904249ed82f09

# The ranking web server is a Rust binary. It is built in a stage of its own
# because the runtime image must not carry a compiler: the same image also
# runs untrusted submission tooling, and a toolchain there would widen what
# a sandbox escape can reach.
FROM rust:1-bookworm@sha256:48b7f435b8fc6378ce43b44f15e3a47fd8919b2825f835c39bd4bd3da50af5b8 AS ranking-build
WORKDIR /build
COPY ranking-web/ ./
RUN cargo build --release

FROM ${BASE_IMAGE}

# Default mirror. Override with --build-arg APT_MIRROR=mirror.example.com
ARG APT_MIRROR=archive.ubuntu.com

RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked <<EOF
#!/bin/bash -ex
    export DEBIAN_FRONTEND=noninteractive
    # Don't delete all the .deb files after install, as that would make the
    # cache useless.
    rm -f /etc/apt/apt.conf.d/docker-clean
    # Note that we use apt-get here instead of plain apt, because plain apt
    # also deletes .deb files after successful install.

    # Use configured mirror for faster builds
    if [ -f /etc/apt/sources.list.d/ubuntu.sources ]; then
        sed -i "s|archive.ubuntu.com|${APT_MIRROR}|g" /etc/apt/sources.list.d/ubuntu.sources
    elif [ -f /etc/apt/sources.list ]; then
        sed -i "s|archive.ubuntu.com|${APT_MIRROR}|g" /etc/apt/sources.list
    fi

    apt-get update
    # No in-build upgrade on purpose: package drift is handled by bumping the pinned
    # BASE_IMAGE digest instead (see base-image policy at top of file).
    # WHY every name carries =<version>: the archive is a live index, so an unpinned name resolves
    # to whatever it serves that day and the same commit builds different bytes (F-9001). With the
    # version written down, a pin the archive can no longer serve fails this install instead of
    # silently resolving another. Re-resolve after a BASE_IMAGE bump: apt-cache policy <name> from
    # the pinned base, or the Packages index for noble/noble-updates/noble-security.
    ARCH=$(dpkg --print-architecture)
    PACKAGES=(
        build-essential=12.10ubuntu1
        # cppreference-doc-en-html removed: ~500MB of offline C/C++ docs,
        # documentation-only, never used at runtime or during grading;
        # grading languages are unaffected.
        curl=8.5.0-2ubuntu10.17
        default-jdk-headless=2:1.21-75+exp1
        fp-compiler=3.2.2+dfsg-32
        ghc=9.4.7-3
        git=1:2.43.0-1ubuntu7.5
        libcap-dev=1:2.66-5ubuntu2.4
        libffi-dev=3.4.6-1build1
        libpq-dev=16.16-0ubuntu0.24.04.1
        libyaml-dev=0.2.5-1build1
        login=1:4.13+dfsg1-4ubuntu3.4
        cgroup-tools=2.0.2-2build1
        mono-mcs=6.8.0.105+dfsg-3.6ubuntu2
        php-cli=2:8.3+93ubuntu2
        passwd=1:4.13+dfsg1-4ubuntu3.4
        postgresql-client=16+257build1.1
        python3=3.12.3-0ubuntu2.1
        python3-dev=3.12.3-0ubuntu2.1
        python3-pip=24.0+dfsg-1ubuntu1.3
        python3-venv=3.12.3-0ubuntu2.1
        rustc=1.75.0+dfsg0ubuntu1-0ubuntu7.4
        shared-mime-info=2.4-4
        sudo=1.9.15p5-3ubuntu5.24.04.5
        wait-for-it=0.0~git20180723-1
        zip=3.0-13ubuntu0.3
    )
    if [ "$ARCH" = "amd64" ]; then
        PACKAGES+=(pypy3=7.3.15+dfsg-1build3)
    fi
    apt-get install -y "${PACKAGES[@]}"
EOF

RUN --mount=type=cache,target=/var/cache/apt,sharing=locked \
    --mount=type=cache,target=/var/lib/apt,sharing=locked <<EOF
#!/bin/bash -ex
    export DEBIAN_FRONTEND=noninteractive

    # Create the isolate user as a system user before anything installs it: the
    # apt package's postinst would otherwise assign it the next free uid (1001),
    # which collides with cmsuser's hardcoded -u 1001 in the later block. A
    # system uid keeps it out of the regular-user range entirely.
    getent passwd isolate >/dev/null || \
        useradd -r -d /var/local/lib/isolate -M -s /usr/sbin/nologin isolate

    # Detect Architecture
    ARCH=$(dpkg --print-architecture)
    
    if [ "$ARCH" = "amd64" ]; then
        echo "Installing Isolate from UCW Repository (AMD64)..."
        CODENAME=$(source /etc/os-release; echo $VERSION_CODENAME)
        echo "deb [arch=amd64 signed-by=/etc/apt/keyrings/isolate.asc]" \
            "http://www.ucw.cz/isolate/debian/ ${CODENAME}-isolate main" \
            >/etc/apt/sources.list.d/isolate.list
        curl https://www.ucw.cz/isolate/debian/signing-key.asc \
            >/etc/apt/keyrings/isolate.asc
        apt-get update
        apt-get install -y isolate=2.7
    else
        echo "Building Isolate from Source (ARM64/Other)..."
        apt-get update
        # Install build dependencies (libcap-dev is already in list, need libsystemd-dev, libseccomp-dev for isolate)
        apt-get install -y libsystemd-dev=255.4-1ubuntu8.19 libseccomp-dev=2.5.5-1ubuntu3.1 asciidoc=10.2.0-2
        
        git clone https://github.com/ioi/isolate.git /tmp/isolate
        pushd /tmp/isolate
        make -j$(nproc)
        make install
        # Manually create isolate group if not exists (source build doesn't always do it)
        getent group isolate || groupadd -r isolate
        popd
        rm -rf /tmp/isolate
    fi
    
    # Common config
    if [ -f /etc/isolate ]; then
        sed -i 's@^cg_root .*@cg_root = /sys/fs/cgroup@' /etc/isolate
    fi

    # Provision the sandbox identity unconditionally: the source branch above
    # only ever creates the isolate group, and the apt package does not set up
    # subuid/subgid either. Without the isolate user and its subordinate uid
    # ranges, isolate's user-namespace sandboxing exits 2 with
    # "User isolate not found in /etc/subuid" on every submission.
    getent passwd isolate >/dev/null || \
        useradd -r -d /var/local/lib/isolate -M -s /usr/sbin/nologin isolate
    mkdir -p /var/local/lib/isolate
    chown isolate:isolate /var/local/lib/isolate
    # 231072 is the third block: ubuntu owns 100000-165535 and useradd grants
    # cmsuser the next block (165536-231071) at :130, so this range collides with neither.
    grep -q '^isolate:' /etc/subuid || echo 'isolate:231072:65536' >> /etc/subuid
    grep -q '^isolate:' /etc/subgid || echo 'isolate:231072:65536' >> /etc/subgid
    # Fail the image build here rather than ship a sandbox that cannot start.
    getent passwd isolate >/dev/null
    grep -q '^isolate:' /etc/subuid
    grep -q '^isolate:' /etc/subgid
EOF

# Create cmsuser user with least-privilege sudo and access to isolate
RUN <<EOF
#!/bin/bash -ex
    # Need to set user ID manually: otherwise it'd be 1000 on debian
    # and 1001 on ubuntu.
    useradd -ms /bin/bash -u 1001 cmsuser
    usermod -aG isolate cmsuser
    # Exact-command sudo whitelist (replaces broad '%sudo ALL=(ALL)
    # NOPASSWD:ALL'): only what runtime compose commands need after the
    # parallel compose consolidation — log/cache dir setup, permission fixes,
    # config writes via tee, isolate cgroup cleanup. Paths verified against
    # ubuntu:noble (usrmerge: /bin -> /usr/bin, /sbin -> /usr/sbin);
    # cgdelete ships at /usr/bin/cgdelete on noble; /usr/sbin/cgdelete
    # included for compatibility with pre-usrmerge layouts and task whitelist.
    {
        echo 'Cmnd_Alias CMS_MKDIR = /usr/bin/mkdir, /bin/mkdir'
        echo 'Cmnd_Alias CMS_CHOWN = /usr/bin/chown, /bin/chown'
        echo 'Cmnd_Alias CMS_CHMOD = /usr/bin/chmod, /bin/chmod'
        echo 'Cmnd_Alias CMS_TEE = /usr/bin/tee, /bin/tee'
        echo 'Cmnd_Alias CMS_CGDELETE = /usr/bin/cgdelete, /usr/sbin/cgdelete'
        echo 'cmsuser ALL=(root) NOPASSWD: CMS_MKDIR, CMS_CHOWN, CMS_CHMOD, CMS_TEE, CMS_CGDELETE'
    } >> /etc/sudoers
    visudo -cf /etc/sudoers
EOF

# Set cmsuser as default user
USER cmsuser
ENV LANG=C.UTF-8

RUN mkdir /home/cmsuser/src
WORKDIR /home/cmsuser/src

# Copy everything first so we can merge constraints
COPY --chown=cmsuser:cmsuser . /home/cmsuser/src

# Merge constraints: Root overrides take precedence over Submodule constraints
RUN <<EOF
#!/bin/bash -ex
    # Create a temporary merged constraints file
    # We put root constraints first so they override src/constraints
    if [ -f constraints.txt ]; then
        cat constraints.txt src/constraints.txt > constraints.merged.txt
        # De-duplicate: Keep first occurrence (the override)
        awk -F'==' '!a[$1]++' constraints.merged.txt > constraints.final.txt
        # Copy the merged result to BOTH locations so any install script finds it
        cp constraints.final.txt constraints.txt
        cp constraints.final.txt src/constraints.txt
        rm constraints.merged.txt constraints.final.txt
    fi
EOF

# Use the install script from src/
RUN --mount=type=cache,target=/home/cmsuser/.cache/pip,uid=1001 python3 src/install.py venv
ENV PATH="/home/cmsuser/cms/bin:$PATH"

RUN pip install --no-cache-dir setuptools==78.1.1

# Built in the ranking-build stage; the runtime layer stays toolchain-free.
COPY --from=ranking-build --chown=cmsuser:cmsuser /build/target/release/cms-ranking /home/cmsuser/cms/bin/cms-ranking

# Install CMS package from the src directory
RUN --mount=type=cache,target=/home/cmsuser/.cache/pip,uid=1001 cd src && python3 install.py cms --devel

# credits.json sits at the checkout root, outside the installed package, so the
# loader's upward walk from site-packages never reaches the copy under src/.
# Place it beside the venv (an ancestor of site-packages) so the walk finds it,
# and pin CMS_CREDITS_FILE so resolution does not depend on the walk at all.
COPY --chown=cmsuser:cmsuser credits.json /home/cmsuser/cms/credits.json
ENV CMS_CREDITS_FILE=/home/cmsuser/cms/credits.json

RUN <<EOF
#!/bin/bash -ex
    sed 's|/cmsuser:your_password_here@localhost:5432/cmsdb"|/postgres@testdb:5432/cmsdbfortesting"|' \
        ./config/cms.sample.toml >../cms/etc/cms-testdb.toml
    sed -e 's|/cmsuser:your_password_here@localhost:5432/cmsdb"|/postgres@devdb:5432/cmsdb"|' \
        -e 's/127.0.0.1/0.0.0.0/' \
        ./config/cms.sample.toml >../cms/etc/cms-devdb.toml
EOF

CMD ["/bin/bash"]
