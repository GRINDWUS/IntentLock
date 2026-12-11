from __future__ import annotations

import hashlib
import time
import uuid
from typing import Any

import httpx
from eth_utils import keccak

from .config import settings


def _keccak_hex(value: str) -> str:
    return "0x" + keccak(value.encode("utf-8")).hex()


class SoulverseAdapter:
    """Clean adapter for Soulverse identity primitives:
    - SoulID: Create / resolve user and agent DIDs
    - SoulScan: Consent-gated face/liveness check returning boolean pass/fail ONLY (never stores images)
    - CMS (SSI): Issue, verify, and revoke W3C VC delegation credentials bound to policyHash + configHash

    Supports SOULVERSE_MODE=mock (local offline showcase) and SOULVERSE_MODE=sandbox (live REST).
    """

    def __init__(self) -> None:
        self.mode = settings.soulverse_mode.lower()
        self.base_url = settings.soulverse_api_base_url.rstrip("/")
        self.api_key = settings.soulverse_api_key
        # In-memory store strictly for mock mode credentials (never stores biometrics)
        self._credentials: dict[str, dict[str, Any]] = {}
        self._dids: dict[str, dict[str, Any]] = {}

    def _headers(self) -> dict[str, str]:
        return {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
        }

    def create_did(self, role: str, address: str) -> dict[str, Any]:
        """Create or retrieve a SoulID DID for a human owner or AI agent."""
        if self.mode == "sandbox" and self.api_key:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    f"{self.base_url}/soulid/did",
                    headers=self._headers(),
                    json={"role": role, "walletAddress": address},
                )
                resp.raise_for_status()
                return resp.json()

        short = address.lower().removeprefix("0x")[:10]
        did = f"did:soul:{role}:{short}"
        record = {
            "did": did,
            "didHash": _keccak_hex(did),
            "role": role,
            "address": address,
            "provider": "soulverse-mock",
            "createdAt": int(time.time()),
        }
        self._dids[did] = record
        return record

    def run_soulscan(self, user_did: str, consent_given: bool) -> dict[str, Any]:
        """Consent-gated SoulScan liveness check.

        PRIVACY INVARIANT: Never accepts, persists, or logs biometric images.
        Returns strictly boolean pass/fail and a timestamp.
        """
        if not consent_given:
            raise ValueError("Explicit user consent is required before running SoulScan.")

        if self.mode == "sandbox" and self.api_key:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    f"{self.base_url}/soulscan/liveness",
                    headers=self._headers(),
                    json={"did": user_did, "consent": True},
                )
                resp.raise_for_status()
                data = resp.json()
                return {
                    "did": user_did,
                    "passed": bool(data.get("passed", False)),
                    "provider": "soulverse-sandbox",
                    "checkedAt": int(time.time()),
                    "biometricStored": False,
                }

        return {
            "did": user_did,
            "passed": True,
            "provider": "soulverse-mock",
            "checkedAt": int(time.time()),
            "biometricStored": False,
            "note": "Only boolean liveness result recorded; zero images stored.",
        }

    def issue_delegation_vc(
        self,
        *,
        issuer_did: str,
        subject_did: str,
        policy_hash: str,
        config_hash: str,
        expiry: int,
    ) -> dict[str, Any]:
        """Issue a W3C Verifiable Credential binding policyHash + configHash to the agent DID."""
        if self.mode == "sandbox" and self.api_key:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    f"{self.base_url}/cms/credentials/issue",
                    headers=self._headers(),
                    json={
                        "issuerDid": issuer_did,
                        "subjectDid": subject_did,
                        "credentialSubject": {
                            "id": subject_did,
                            "policyHash": policy_hash,
                            "configHash": config_hash,
                            "expiry": expiry,
                        },
                    },
                )
                resp.raise_for_status()
                return resp.json()

        cred_id = f"urn:uuid:{uuid.uuid4()}"
        vc = {
            "@context": ["https://www.w3.org/2018/credentials/v1"],
            "id": cred_id,
            "type": ["VerifiableCredential", "IntentLockDelegationCredential"],
            "issuer": issuer_did,
            "issuanceDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime()),
            "expirationDate": time.strftime("%Y-%m-%dT%H:%M:%SZ", time.gmtime(expiry)),
            "credentialSubject": {
                "id": subject_did,
                "policyHash": policy_hash,
                "configHash": config_hash,
                "expiry": expiry,
            },
            "status": "valid",
            "provider": "soulverse-mock",
        }
        digest = hashlib.sha256(f"{cred_id}:{policy_hash}:{config_hash}:{expiry}".encode()).hexdigest()
        credential_hash = "0x" + digest
        record = {
            "credentialId": cred_id,
            "credentialHash": credential_hash,
            "credential": vc,
            "revoked": False,
        }
        self._credentials[cred_id] = record
        return record

    def verify_credential(self, credential_id: str) -> dict[str, Any]:
        if self.mode == "sandbox" and self.api_key:
            with httpx.Client(timeout=15.0) as client:
                resp = client.get(
                    f"{self.base_url}/cms/credentials/{credential_id}/verify",
                    headers=self._headers(),
                )
                resp.raise_for_status()
                return resp.json()

        rec = self._credentials.get(credential_id)
        if not rec:
            return {"credentialId": credential_id, "valid": False, "reason": "NOT_FOUND"}
        if rec["revoked"]:
            return {"credentialId": credential_id, "valid": False, "reason": "REVOKED"}
        return {"credentialId": credential_id, "valid": True, "credentialHash": rec["credentialHash"]}

    def revoke_credential(self, credential_id: str) -> dict[str, Any]:
        if self.mode == "sandbox" and self.api_key:
            with httpx.Client(timeout=15.0) as client:
                resp = client.post(
                    f"{self.base_url}/cms/credentials/{credential_id}/revoke",
                    headers=self._headers(),
                )
                resp.raise_for_status()
                return resp.json()

        rec = self._credentials.get(credential_id)
        if not rec:
            return {"credentialId": credential_id, "revoked": True, "note": "Already inactive"}
        rec["revoked"] = True
        rec["credential"]["status"] = "revoked"
        return {"credentialId": credential_id, "revoked": True, "revokedAt": int(time.time())}


soulverse = SoulverseAdapter()

