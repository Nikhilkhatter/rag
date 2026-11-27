package main

import (
	"bufio"
	"fmt"
	"os"
	"strings"
)

type Animal interface {
	Eat()
	Move()
	Speak()
}

type Cow struct {
	Name string
}

func (c Cow) Speak() {
	fmt.Println("moo!")
}
func (c Cow) Eat() {
	fmt.Print("grass")
}
func (c Cow) Move() {
	fmt.Print("walk")
}

type Bird struct {
	Name string
}

func (c Bird) Speak() {
	fmt.Println("peep!")
}
func (c Bird) Eat() {
	fmt.Print("worms")
}
func (c Bird) Move() {
	fmt.Print("fly")
}

type Snake struct {
	Name string
}

func (c Snake) Speak() {
	fmt.Println("hsss!")
}
func (c Snake) Eat() {
	fmt.Print("mice")
}
func (c Snake) Move() {
	fmt.Print("slither")
}

func AnimalAction(act Animal) {

}

func main() {

	scanner := bufio.NewScanner(os.Stdin)
	animals := make(map[string]Animal)

	for {
		fmt.Println(">")
		//scanned, _ := fmt.Scan(&query_text)

		if !scanner.Scan() {
			break
		}

		query_text := scanner.Text()

		string_parts := strings.Fields(query_text)
		query_text = strings.ToLower(string_parts[0])

		switch string_parts[0] {
		case "query":

			animalname := string_parts[1]
			animal_action := string_parts[2]

			animal, exist := animals[animalname]
			if exist {
				switch animal_action {
				case "eat":
					animal.Eat()
				case "move":
					animal.Move()
				case "speak":
					animal.Speak()
				}
			}

		case "newanimal":
			animal_name := string_parts[1]
			animal_type := string_parts[2]
			var animal Animal

			switch animal_type {
			case "bird":
				animal = Bird{animal_name}
			case "cow":
				animal = Cow{animal_name}
			case "snake":
				animal = Snake{animal_name}
			}

			animals[string_parts[1]] = animal

		}

	}
}
