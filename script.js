const professionals = [
    { name: "Construtora Alpha", specialty: "Construtora", rating: 4.8, logo: "ALPHA" },
    { name: "Arquiteta Mariana Silva", specialty: "Arquiteta", rating: 4.6, logo: "ARQ" },
    { name: "Engenheiro Carlos Pereira", specialty: "Engenheiro Civil", rating: 4.9, logo: "ENG" },
    { name: "Advogados Sousa e Berguer", specialty: "Direito Ambiental", rating: 4.3, logo: "ADV" },
    { name: "Consultoria Ramos", specialty: "Projetos e Aprovações", rating: 4.9, logo: "CR" },
    { name: "Contrumark", specialty: "Materiais de Construção", rating: 4.8, logo: "MC" }
];

const catalog = document.getElementById("catalog");
const search = document.getElementById("search");

// Chat elements
const aiBtn = document.getElementById("ai-btn");
const chatModal = document.getElementById("chat-modal");
const closeChat = document.getElementById("close-chat");
const chatMessages = document.getElementById("chat-messages");
const chatInput = document.getElementById("chat-input");
const sendBtn = document.getElementById("send-btn");

let lastAIQuestion = null;

function stars(r) {
    return "★".repeat(Math.floor(r)) + ` (${r})`;
}

function render(list) {
    catalog.innerHTML = "";

    list.forEach(p => {
        catalog.innerHTML += `
            <div class="card">
                <div class="logo">${p.logo}</div>
                <h3>${p.name}</h3>
                <strong>${p.specialty}</strong>
                <div class="rating">${stars(p.rating)}</div>
                <div class="verified">✔ Profissional verificado</div>
                <button>Contratar</button>
            </div>
        `;
    });
}

search.addEventListener("keyup", () => {
    const term = search.value.toLowerCase();
    render(professionals.filter(p => p.specialty.toLowerCase().includes(term)));
});

// Chat functions
aiBtn.addEventListener("click", () => {
    chatModal.style.display = "block";
});

closeChat.addEventListener("click", () => {
    chatModal.style.display = "none";
});

function addMessage(text, sender) {
    const msgDiv = document.createElement("div");
    msgDiv.className = `message ${sender}`;
    msgDiv.textContent = text;
    chatMessages.appendChild(msgDiv);
    chatMessages.scrollTop = chatMessages.scrollHeight;
}



sendBtn.addEventListener("click", async () => {
    const userMsg = chatInput.value.trim();
    if (userMsg) {
        addMessage(userMsg, "user");
        const aiResp = await getAIResponse(userMsg);
        setTimeout(() => addMessage(aiResp, "ai"), 500); // Simula delay da IA
        chatInput.value = "";
    }
});

chatInput.addEventListener("keypress", async (e) => {
    if (e.key === "Enter") {
        sendBtn.click();
    }
});

render(professionals);