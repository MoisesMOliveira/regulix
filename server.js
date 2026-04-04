import express from "express";
import cors from "cors";
import OpenAI from "openai";

const app = express();
app.use(cors());
app.use(express.json());

const openai = new OpenAI({
    apiKey: process.env.OPENAI_API_KEY
});

app.post("/chat", async (req, res) => {
    try {
        const { message } = req.body;

        const completion = await openai.chat.completions.create({
            model: "gpt-4.1-mini",
            messages: [
                {
                    role: "system",
                    content:
                        "Você é a assistente do site ObraCerta. Oriente o usuário sobre qual profissional contratar para obras ou reformas no Brasil. Use linguagem simples, sem instruções técnicas."
                },
                { role: "user", content: message }
            ],
            temperature: 0.6,
            max_tokens: 250
        });

        res.json({
            reply: completion.choices[0].message.content
        });

    } catch (error) {
        console.error(error);
        res.status(500).json({
            reply: "Erro ao consultar a IA."
        });
    }
});

app.listen(3000, () => {
    console.log("✅ IA rodando em http://localhost:3000");
});